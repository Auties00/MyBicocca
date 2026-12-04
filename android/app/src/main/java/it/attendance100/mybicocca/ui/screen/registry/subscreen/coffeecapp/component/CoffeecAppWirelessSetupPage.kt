package it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component

import android.Manifest
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.requiredHeight
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.OpenInNew
import androidx.compose.material.icons.outlined.Build
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.ExpandLess
import androidx.compose.material.icons.outlined.ExpandMore
import androidx.compose.material.icons.outlined.Notifications
import androidx.compose.material.icons.outlined.Shield
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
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
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.tooling.preview.Preview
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
import it.attendance100.mybicocca.ui.component.modal.LocalSheetPageMaxHeight
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppTestTags

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun CoffeecAppWirelessSetupContent(
    onDone: () -> Unit,
    previewDevelopmentEnabled: Boolean? = null,
    previewNotificationsGranted: Boolean? = null,
    previewWirelessEnabled: Boolean? = null,
    previewGranted: Boolean? = null,
    previewPhase: AdbGrantPhase? = null,
    previewDiscoveredPort: Int? = null,
    previewMessage: String? = null,
) {
    val context = LocalContext.current
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    val grantState by AdbGrantState.state.collectAsStateWithLifecycle()
    val phase = previewPhase ?: grantState.phase
    val granted = previewGranted
        ?: (grantState.isPermissionGranted || AdbGrantState.isPermissionGranted(context))
    val notificationPermissions = remember(context) { NotificationPermissions(context) }
    var developmentEnabled by remember {
        mutableStateOf(previewDevelopmentEnabled ?: developmentOptionsEnabled(context))
    }
    var notificationsGranted by remember {
        mutableStateOf(
            previewNotificationsGranted
                ?: (notificationPermissions.hasPostPermission() && notificationPermissions.areNotificationsEnabled()),
        )
    }
    var wirelessEnabled by remember {
        mutableStateOf(previewWirelessEnabled ?: wirelessDebuggingEnabled(context))
    }
    var developmentExpanded by rememberSaveable { mutableStateOf(false) }
    var notificationsExpanded by rememberSaveable { mutableStateOf(false) }
    var wirelessExpanded by rememberSaveable { mutableStateOf(false) }
    var pairingExpanded by rememberSaveable { mutableStateOf(true) }
    var initialized by rememberSaveable { mutableStateOf(false) }
    var showManualCode by remember { mutableStateOf(false) }
    var manualError by remember { mutableStateOf(false) }
    var pendingStart by remember { mutableStateOf(false) }
    val isPreview = previewDevelopmentEnabled != null ||
            previewNotificationsGranted != null ||
            previewWirelessEnabled != null ||
            previewGranted != null ||
            previewPhase != null

    fun refreshDeviceState() {
        if (!isPreview) {
            developmentEnabled = developmentOptionsEnabled(context)
            notificationsGranted =
                notificationPermissions.hasPostPermission() && notificationPermissions.areNotificationsEnabled()
            wirelessEnabled = wirelessDebuggingEnabled(context)
        }
        AdbGrantState.refreshPermission(context)
    }

    val notificationLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission(),
    ) { allowed ->
        notificationsGranted = allowed &&
                notificationPermissions.hasPostPermission() &&
                notificationPermissions.areNotificationsEnabled()
        if (pendingStart) {
            pendingStart = false
            AdbGrantController.start(context)
            openDeveloperOptions(context)
        }
    }

    fun startPairing() {
        notificationsGranted =
            notificationPermissions.hasPostPermission() && notificationPermissions.areNotificationsEnabled()
        if (!notificationPermissions.hasPostPermission() && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            pendingStart = true
            notificationLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
        } else {
            AdbGrantController.start(context)
            openDeveloperOptions(context)
        }
    }

    LaunchedEffect(Unit) {
        refreshDeviceState()
        developmentExpanded = !developmentEnabled
        notificationsExpanded = !notificationsGranted
        wirelessExpanded = !wirelessEnabled
        initialized = true
    }
    LaunchedEffect(developmentEnabled, notificationsGranted, wirelessEnabled) {
        if (!initialized) return@LaunchedEffect
        if (developmentEnabled) developmentExpanded = false
        if (notificationsGranted) notificationsExpanded = false
        if (wirelessEnabled) wirelessExpanded = false
    }
    LaunchedEffect(phase) {
        if (phase == AdbGrantPhase.PAIRING || phase == AdbGrantPhase.GRANTED) showManualCode = false
    }

    val lifecycle = LocalLifecycleOwner.current.lifecycle
    DisposableEffect(lifecycle) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) refreshDeviceState()
        }
        lifecycle.addObserver(observer)
        onDispose { lifecycle.removeObserver(observer) }
    }
    DisposableEffect(Unit) {
        onDispose {
            val current = AdbGrantState.state.value.phase
            if (current == AdbGrantPhase.SEARCHING ||
                current == AdbGrantPhase.PORT_FOUND ||
                current == AdbGrantPhase.PAIRING
            ) {
                AdbGrantController.stop(context)
            }
        }
    }

    if (granted) {
        CoffeecAppSetupSuccessBody(
            onDone = onDone,
            modifier = Modifier
                .fillMaxSize()
                .navigationBarsPadding(),
        )
    } else {
        val pageHeight = LocalSheetPageMaxHeight.current
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .then(
                    if (pageHeight != null) Modifier.requiredHeight(pageHeight)
                    else Modifier.fillMaxHeight(),
                )
                .navigationBarsPadding(),
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .weight(1f)
                    .verticalScroll(rememberScrollState())
                    .padding(start = 20.dp, end = 20.dp, bottom = 24.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Text(
                    text = stringResource(R.string.coffeecapp_setup_wizard_intro),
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
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Icon(
                            Icons.Outlined.Shield,
                            contentDescription = null,
                            modifier = Modifier.size(20.dp)
                        )
                        Text(
                            text = stringResource(R.string.coffeecapp_setup_warning),
                            style = MaterialTheme.typography.bodySmall,
                        )
                    }
                }

                SetupStepCard(
                    number = 1,
                    title = stringResource(R.string.coffeecapp_setup_step_dev_title),
                    completed = developmentEnabled,
                    summary = stringResource(R.string.coffeecapp_setup_step_dev_done),
                    expanded = developmentExpanded,
                    onToggle = { developmentExpanded = !developmentExpanded },
                ) {
                    Text(
                        text = stringResource(R.string.coffeecapp_setup_step_dev_body),
                        style = MaterialTheme.typography.bodyMedium,
                    )
                    BuildNumberHint()
                    Button(
                        onClick = {
                            haptic.tap()
                            if (developmentEnabled) openDeveloperOptions(context) else openAboutPhone(
                                context
                            )
                        },
                        shapes = ButtonDefaults.shapes(),
                        modifier = Modifier
                            .fillMaxWidth()
                            .heightIn(min = ButtonDefaults.MediumContainerHeight),
                    ) {
                        Text(
                            stringResource(
                                if (developmentEnabled) R.string.coffeecapp_setup_open_dev
                                else R.string.coffeecapp_setup_open_about,
                            ),
                        )
                    }
                }

                SetupStepCard(
                    number = 2,
                    title = stringResource(R.string.coffeecapp_setup_step_notifications_title),
                    completed = notificationsGranted,
                    summary = stringResource(R.string.coffeecapp_setup_step_notifications_done),
                    expanded = notificationsExpanded,
                    onToggle = { notificationsExpanded = !notificationsExpanded },
                ) {
                    Text(
                        text = stringResource(R.string.coffeecapp_setup_step_notifications_body),
                        style = MaterialTheme.typography.bodyMedium,
                    )
                    if (!notificationsGranted) {
                        val showAllowButton =
                            Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
                                    (!notificationPermissions.hasPostPermission() || previewNotificationsGranted == false)
                        if (showAllowButton) {
                            Button(
                                onClick = {
                                    haptic.tap()
                                    pendingStart = false
                                    notificationLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
                                },
                                shapes = ButtonDefaults.shapes(),
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .heightIn(min = ButtonDefaults.MediumContainerHeight),
                            ) {
                                Text(stringResource(R.string.coffeecapp_setup_allow_notifications))
                            }
                        }
                        TextButton(onClick = { openNotificationSettings(context) }) {
                            Text(stringResource(R.string.coffeecapp_setup_open_notification_settings))
                        }
                    }
                }

                SetupStepCard(
                    number = 3,
                    title = stringResource(R.string.coffeecapp_setup_step_wireless_title),
                    completed = wirelessEnabled,
                    summary = stringResource(R.string.coffeecapp_setup_step_wireless_done),
                    expanded = wirelessExpanded,
                    onToggle = { wirelessExpanded = !wirelessExpanded },
                ) {
                    Text(
                        text = stringResource(R.string.coffeecapp_setup_step_wireless_body),
                        style = MaterialTheme.typography.bodyMedium,
                    )
                    Button(
                        onClick = {
                            haptic.tap()
                            openDeveloperOptions(context)
                        },
                        shapes = ButtonDefaults.shapes(),
                        modifier = Modifier
                            .fillMaxWidth()
                            .heightIn(min = ButtonDefaults.MediumContainerHeight),
                    ) {
                        Text(stringResource(R.string.coffeecapp_setup_open_dev))
                    }
                    TextButton(onClick = { openWirelessSetupGuide(context) }) {
                        Icon(
                            Icons.AutoMirrored.Outlined.OpenInNew,
                            contentDescription = null,
                            modifier = Modifier.size(18.dp)
                        )
                        Text(
                            text = stringResource(R.string.coffeecapp_setup_guide),
                            modifier = Modifier.padding(start = 6.dp),
                        )
                    }
                }

                SetupStepCard(
                    number = 4,
                    title = stringResource(R.string.coffeecapp_setup_step_pairing_title),
                    completed = false,
                    summary = "",
                    expanded = pairingExpanded,
                    onToggle = { pairingExpanded = !pairingExpanded },
                ) {
                    PairingStepBody(
                        phase = phase,
                        message = previewMessage ?: grantState.message,
                        discoveredPort = previewDiscoveredPort ?: grantState.discoveredPort,
                        notificationsGranted = notificationsGranted,
                        onStart = { haptic.tap(); startPairing() },
                        onManualCode = { showManualCode = true },
                        onOpenDeveloperOptions = {
                            haptic.tap()
                            openDeveloperOptions(context)
                        },
                        onCancel = {
                            haptic.tap()
                            AdbGrantController.stop(context)
                        },
                    )
                }
            }

            Text(
                text = stringResource(R.string.coffeecapp_setup_nfc_note),
                style = MaterialTheme.typography.bodySmall,
                color = scheme.onSurfaceVariant,
                modifier = Modifier.padding(start = 20.dp, end = 20.dp, bottom = 24.dp),
            )
        }
    }

    if (showManualCode) {
        PairingCodeDialog(
            error = manualError,
            onDismiss = { showManualCode = false },
            onSubmit = { code ->
                val accepted = AdbGrantController.submitPairingCode(context, code)
                manualError = !accepted
                if (accepted) showManualCode = false
            },
        )
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun PairingStepBody(
    phase: AdbGrantPhase,
    message: String,
    discoveredPort: Int?,
    notificationsGranted: Boolean,
    onStart: () -> Unit,
    onManualCode: () -> Unit,
    onOpenDeveloperOptions: () -> Unit,
    onCancel: () -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    Text(
        text = stringResource(R.string.coffeecapp_setup_step_pairing_body),
        style = MaterialTheme.typography.bodyMedium,
    )
    PairingBullet(1, stringResource(R.string.coffeecapp_setup_pairing_bullet_1))
    PairingBullet(2, stringResource(R.string.coffeecapp_setup_pairing_bullet_2))
    PairingBullet(3, stringResource(R.string.coffeecapp_setup_pairing_bullet_3))

    if (!notificationsGranted) {
        Surface(
            shape = RoundedCornerShape(16.dp),
            color = scheme.errorContainer,
            contentColor = scheme.onErrorContainer,
            modifier = Modifier.fillMaxWidth(),
        ) {
            Row(
                modifier = Modifier.padding(12.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Icon(
                    Icons.Outlined.Notifications,
                    contentDescription = null,
                    modifier = Modifier.size(18.dp)
                )
                Text(
                    text = stringResource(R.string.coffeecapp_setup_notifications_needed_hint),
                    style = MaterialTheme.typography.bodySmall,
                )
            }
        }
    }

    when (phase) {
        AdbGrantPhase.IDLE -> {
            Button(
                onClick = onStart,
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
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                CircularProgressIndicator(modifier = Modifier.size(20.dp), strokeWidth = 2.dp)
                Text(
                    text = if (phase == AdbGrantPhase.SEARCHING) {
                        stringResource(R.string.coffeecapp_setup_pairing_waiting)
                    } else {
                        stringResource(R.string.coffeecapp_setup_pairing_found, discoveredPort ?: 0)
                    },
                    style = MaterialTheme.typography.bodyMedium,
                )
            }
            TextButton(onClick = onOpenDeveloperOptions) {
                Text(stringResource(R.string.coffeecapp_setup_open_dev))
            }
            if (phase == AdbGrantPhase.PORT_FOUND) {
                TextButton(onClick = onManualCode) {
                    Text(stringResource(R.string.coffeecapp_setup_enter_code))
                }
            }
            TextButton(onClick = onCancel) { Text(stringResource(R.string.coffeecapp_setup_stop)) }
        }

        AdbGrantPhase.PAIRING -> {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                CircularProgressIndicator(modifier = Modifier.size(20.dp), strokeWidth = 2.dp)
                Text(
                    text = stringResource(R.string.coffeecapp_setup_pairing_active),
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
                    Icon(
                        Icons.Outlined.ErrorOutline,
                        contentDescription = null,
                        modifier = Modifier.size(20.dp)
                    )
                    Text(
                        text = message.ifBlank { stringResource(R.string.coffeecapp_setup_failed) },
                        style = MaterialTheme.typography.bodySmall,
                    )
                }
            }
            Button(
                onClick = onStart,
                shapes = ButtonDefaults.shapes(),
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = ButtonDefaults.MediumContainerHeight),
            ) { Text(stringResource(R.string.coffeecapp_setup_retry)) }
            if (discoveredPort != null) {
                TextButton(onClick = onManualCode) {
                    Text(stringResource(R.string.coffeecapp_setup_enter_code))
                }
            }
        }

        AdbGrantPhase.GRANTED -> Unit
    }
}

@Composable
private fun PairingBullet(number: Int, text: String) {
    val scheme = MaterialTheme.colorScheme
    Row(verticalAlignment = Alignment.Top) {
        Surface(
            shape = CircleShape,
            color = scheme.surfaceContainerHighest,
            contentColor = scheme.onSurfaceVariant,
        ) {
            Box(modifier = Modifier.size(22.dp), contentAlignment = Alignment.Center) {
                Text(number.toString(), style = MaterialTheme.typography.labelSmall)
            }
        }
        Text(
            text = text,
            style = MaterialTheme.typography.bodySmall,
            color = scheme.onSurfaceVariant,
            modifier = Modifier.padding(start = 10.dp),
        )
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun SetupStepCard(
    number: Int,
    title: String,
    completed: Boolean,
    summary: String,
    expanded: Boolean,
    onToggle: () -> Unit,
    content: @Composable ColumnScope.() -> Unit,
) {
    val scheme = MaterialTheme.colorScheme

    Surface(
        shape = RoundedCornerShape(28.dp),
        color = if (completed) scheme.surfaceContainerLow else scheme.surfaceContainerHigh,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable(onClick = onToggle)
                    .padding(16.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Surface(
                    shape = CircleShape,
                    color = if (completed) scheme.tertiaryContainer else scheme.primaryContainer,
                    contentColor = if (completed) scheme.onTertiaryContainer else scheme.onPrimaryContainer,
                ) {
                    Box(modifier = Modifier.size(34.dp), contentAlignment = Alignment.Center) {
                        if (completed) {
                            Icon(
                                Icons.Outlined.Check,
                                contentDescription = null,
                                modifier = Modifier.size(18.dp),
                            )
                        } else {
                            Text(
                                text = number.toString(),
                                style = MaterialTheme.typography.labelLarge,
                                fontWeight = FontWeight.Bold,
                            )
                        }
                    }
                }
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = title,
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.SemiBold,
                    )
                    AnimatedVisibility(
                        visible = completed,
                        enter = fadeIn() + slideInVertically(),
                        exit = fadeOut() + slideOutVertically(),
                    ) {
                        Text(
                            text = summary,
                            style = MaterialTheme.typography.bodySmall,
                            color = scheme.primary,
                        )
                    }
                }
                Icon(
                    imageVector = if (expanded) Icons.Outlined.ExpandLess else Icons.Outlined.ExpandMore,
                    contentDescription = null,
                    tint = scheme.onSurfaceVariant,
                )
            }
            AnimatedVisibility(visible = expanded) {
                Column(
                    modifier = Modifier.padding(start = 16.dp, end = 16.dp, bottom = 16.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                    content = content,
                )
            }
        }
    }
}

@Composable
private fun BuildNumberHint() {
    val scheme = MaterialTheme.colorScheme
    val transition = rememberInfiniteTransition(label = "build-number")
    val pulse by transition.animateFloat(
        initialValue = 0.55f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(
            animation = tween(900, easing = FastOutSlowInEasing),
            repeatMode = RepeatMode.Reverse,
        ),
        label = "build-number-pulse",
    )
    Surface(
        shape = RoundedCornerShape(16.dp),
        color = scheme.surface,
        border = BorderStroke(1.dp, scheme.primary.copy(alpha = 0.35f + 0.35f * pulse)),
        modifier = Modifier
            .fillMaxWidth()
            .graphicsLayer {
                scaleX = 0.99f + 0.01f * pulse
                scaleY = 0.99f + 0.01f * pulse
            },
    ) {
        Row(
            modifier = Modifier.padding(14.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Surface(
                shape = CircleShape,
                color = scheme.primary.copy(alpha = 0.14f),
            ) {
                Icon(
                    Icons.Outlined.Build,
                    contentDescription = null,
                    tint = scheme.primary,
                    modifier = Modifier
                        .padding(9.dp)
                        .size(20.dp),
                )
            }
            Text(
                text = stringResource(R.string.coffeecapp_setup_build_number_hint),
                style = MaterialTheme.typography.titleSmall,
                fontWeight = FontWeight.SemiBold,
                modifier = Modifier.weight(1f),
            )
            Surface(
                shape = CircleShape,
                color = scheme.primary.copy(alpha = 0.12f + 0.2f * pulse),
            ) {
                Box(modifier = Modifier.size(26.dp), contentAlignment = Alignment.Center) {
                    Text(
                        text = "7",
                        style = MaterialTheme.typography.labelLarge,
                        fontWeight = FontWeight.Bold,
                        color = scheme.primary,
                    )
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun CoffeecAppSetupSuccessBody(
    onDone: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val transition = rememberInfiniteTransition(label = "ready")
    val pulse by transition.animateFloat(
        initialValue = 0.94f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(
            animation = tween(1_200, easing = FastOutSlowInEasing),
            repeatMode = RepeatMode.Reverse,
        ),
        label = "ready-pulse",
    )
    Column(
        modifier = modifier
            .fillMaxSize()
            .padding(28.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Surface(
            shape = CircleShape,
            color = scheme.tertiaryContainer,
            contentColor = scheme.onTertiaryContainer,
            modifier = Modifier
                .size(112.dp)
                .graphicsLayer {
                    scaleX = pulse
                    scaleY = pulse
                },
        ) {
            Box(contentAlignment = Alignment.Center) {
                Icon(
                    Icons.Outlined.CheckCircle,
                    contentDescription = null,
                    modifier = Modifier.size(60.dp)
                )
            }
        }
        Spacer(Modifier.height(26.dp))
        Text(
            text = stringResource(R.string.coffeecapp_setup_wizard_ready_title),
            style = MaterialTheme.typography.headlineSmall,
            fontWeight = FontWeight.Bold,
            textAlign = TextAlign.Center,
        )
        Spacer(Modifier.height(10.dp))
        Text(
            text = stringResource(R.string.coffeecapp_setup_wizard_ready_body),
            style = MaterialTheme.typography.bodyMedium,
            color = scheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
        )
        Spacer(Modifier.height(32.dp))
        Button(
            onClick = onDone,
            shapes = ButtonDefaults.shapes(),
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = ButtonDefaults.MediumContainerHeight),
        ) { Text(stringResource(R.string.coffeecapp_setup_done)) }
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
                    keyboardOptions = KeyboardOptions(
                        keyboardType = KeyboardType.Number,
                        imeAction = ImeAction.Done,
                    ),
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

@Preview(name = "Coffee cApp wireless setup", widthDp = COFFEECAPP_PREVIEW_WIDTH, heightDp = 770)
@Composable
private fun CoffeecAppWirelessSetupPreview() {
    CoffeecAppPreviewHost {
        CoffeecAppWirelessSetupContent(
            onDone = {},
            previewDevelopmentEnabled = false,
            previewNotificationsGranted = false,
            previewWirelessEnabled = false,
            previewGranted = false,
            previewPhase = AdbGrantPhase.IDLE,
        )
    }
}

@Preview(
    name = "Coffee cApp wireless setup, pairing",
    widthDp = COFFEECAPP_PREVIEW_WIDTH,
    heightDp = 1105
)
@Composable
private fun CoffeecAppWirelessSetupPairingPreview() {
    CoffeecAppPreviewHost {
        CoffeecAppWirelessSetupContent(
            onDone = {},
            previewDevelopmentEnabled = true,
            previewNotificationsGranted = true,
            previewWirelessEnabled = true,
            previewGranted = false,
            previewPhase = AdbGrantPhase.PORT_FOUND,
            previewDiscoveredPort = 37_123,
        )
    }
}

@Preview(
    name = "Coffee cApp wireless setup, ready",
    widthDp = COFFEECAPP_PREVIEW_WIDTH,
    heightDp = 780
)
@Composable
private fun CoffeecAppWirelessSetupReadyPreview() {
    CoffeecAppPreviewHost {
        CoffeecAppWirelessSetupContent(
            onDone = {},
            previewDevelopmentEnabled = true,
            previewNotificationsGranted = true,
            previewWirelessEnabled = true,
            previewGranted = true,
            previewPhase = AdbGrantPhase.GRANTED,
        )
    }
}
