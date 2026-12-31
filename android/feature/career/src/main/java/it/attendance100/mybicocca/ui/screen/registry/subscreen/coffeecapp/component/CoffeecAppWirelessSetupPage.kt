package it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component

import android.Manifest
import android.content.res.Configuration
import android.os.Build
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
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
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.ExpandMore
import androidx.compose.material.icons.outlined.Nfc
import androidx.compose.material.icons.outlined.Notifications
import androidx.compose.material.icons.outlined.Shield
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.LoadingIndicator
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialShapes
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.toShape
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.painter.Painter
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.FirstBaseline
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import it.attendance100.mybicocca.ui.component.button.ConnectedButtonPairDefaults
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.ui.component.button.TextButton
import it.attendance100.mybicocca.ui.component.input.accentFieldColors
import it.attendance100.mybicocca.ui.component.permission.rememberPermissionRequest
import it.attendance100.mybicocca.core.adb.AdbGrantController
import it.attendance100.mybicocca.core.adb.AdbGrantPhase
import it.attendance100.mybicocca.core.adb.AdbGrantState
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.data.notification.NotificationPermissions
import it.attendance100.mybicocca.ui.component.brand.anyPainterResource
import it.attendance100.mybicocca.ui.component.modal.LocalSheetPageMaxHeight
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppTestTags
import it.attendance100.mybicocca.ui.theme.LocalDarkTheme
import kotlinx.coroutines.delay
import java.time.LocalDateTime
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlin.random.Random

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun CoffeecAppWirelessSetupContent(
    previewDevelopmentEnabled: Boolean? = null,
    previewNotificationsGranted: Boolean? = null,
    previewWirelessEnabled: Boolean? = null,
    previewPhase: AdbGrantPhase? = null,
    previewDiscoveredPort: Int? = null,
    previewCodeRejected: Boolean? = null,
) {
    val context = LocalContext.current
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    val grantState by AdbGrantState.state.collectAsStateWithLifecycle()
    val phase = previewPhase ?: grantState.phase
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

    val notificationRequest = rememberPermissionRequest(listOf(Manifest.permission.POST_NOTIFICATIONS)) { allowed ->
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
        // A blocked permission would only open settings here, so pairing goes ahead without it.
        if (!notificationPermissions.hasPostPermission() &&
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            !notificationRequest.blocked
        ) {
            pendingStart = true
            notificationRequest.launch()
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
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            Text(
                text = stringResource(R.string.coffeecapp_setup_wizard_intro),
                style = MaterialTheme.typography.bodyMedium,
                color = scheme.onSurfaceVariant,
            )
            SetupIllustrationCard(
                painter = anyPainterResource(R.drawable.wireless_debugging_wide_logo),
                imageWidthFraction = 0.8f,
            )
            SetupNote(
                icon = Icons.Outlined.Shield,
                text = stringResource(R.string.coffeecapp_setup_warning),
            )

            // The four steps read as one connected group, like a settings list.
            Column(verticalArrangement = Arrangement.spacedBy(SETUP_STEP_GAP)) {
                SetupStepCard(
                    number = 1,
                    title = stringResource(R.string.coffeecapp_setup_step_dev_title),
                    completed = developmentEnabled,
                    summary = stringResource(R.string.coffeecapp_setup_step_dev_done),
                    expanded = developmentExpanded,
                    onToggle = { developmentExpanded = !developmentExpanded },
                    shape = setupStepShape(index = 0, count = 4),
                ) {
                    Text(
                        text = stringResource(R.string.coffeecapp_setup_step_dev_body),
                        style = MaterialTheme.typography.bodyMedium,
                    )
                    BuildNumberHint()
                    Button(
                        colors = ConnectedButtonPairDefaults.primaryColors(),
                        onClick = {
                            haptic.tap()
                            if (developmentEnabled) openDeveloperOptions(context) else openAboutPhone(context)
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
                    shape = setupStepShape(index = 1, count = 4),
                ) {
                    Text(
                        text = stringResource(R.string.coffeecapp_setup_step_notifications_body),
                        style = MaterialTheme.typography.bodyMedium,
                    )
                    if (!notificationsGranted) {
                        // Once Android stops asking, the settings link below is the way in.
                        val showAllowButton =
                            Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
                                !notificationRequest.blocked &&
                                (!notificationPermissions.hasPostPermission() || previewNotificationsGranted == false)
                        if (showAllowButton) {
                            Button(
                                colors = ConnectedButtonPairDefaults.primaryColors(),
                                onClick = {
                                    haptic.tap()
                                    pendingStart = false
                                    notificationRequest.launch()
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
                    shape = setupStepShape(index = 2, count = 4),
                ) {
                    Text(
                        text = stringResource(R.string.coffeecapp_setup_step_wireless_body),
                        style = MaterialTheme.typography.bodyMedium,
                    )
                    Button(
                        colors = ConnectedButtonPairDefaults.primaryColors(),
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
                            modifier = Modifier.size(18.dp),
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
                    shape = setupStepShape(index = 3, count = 4),
                ) {
                    PairingStepBody(
                        phase = phase,
                        discoveredPort = previewDiscoveredPort ?: grantState.discoveredPort,
                        message = grantState.message,
                        codeRejected = previewCodeRejected ?: grantState.codeRejected,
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

            Row(
                modifier = Modifier.padding(horizontal = 4.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(
                    Icons.Outlined.Nfc,
                    contentDescription = null,
                    tint = scheme.onSurfaceVariant,
                    modifier = Modifier.size(16.dp),
                )
                Text(
                    text = stringResource(R.string.coffeecapp_setup_nfc_note),
                    style = MaterialTheme.typography.bodySmall,
                    color = scheme.onSurfaceVariant,
                )
            }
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
    discoveredPort: Int?,
    message: String,
    codeRejected: Boolean,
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
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        PairingBullet(1, stringResource(R.string.coffeecapp_setup_pairing_bullet_1))
        PairingBullet(2, stringResource(R.string.coffeecapp_setup_pairing_bullet_2))
        PairingBullet(3, stringResource(R.string.coffeecapp_setup_pairing_bullet_3))
    }

    when (phase) {
        AdbGrantPhase.IDLE -> {
            // A prerequisite, not a failure: Start pairing asks for the permission itself.
            if (!notificationsGranted) {
                Row(
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Icon(
                        Icons.Outlined.Notifications,
                        contentDescription = null,
                        tint = scheme.primary,
                        modifier = Modifier.size(18.dp),
                    )
                    Text(
                        text = stringResource(R.string.coffeecapp_setup_notifications_needed_hint),
                        style = MaterialTheme.typography.bodySmall,
                        color = scheme.onSurfaceVariant,
                    )
                }
            }
            Button(
                colors = ConnectedButtonPairDefaults.primaryColors(),
                onClick = onStart,
                shapes = ButtonDefaults.shapes(),
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = ButtonDefaults.MediumContainerHeight)
                    .testTag(CoffeecAppTestTags.ADB_START),
            ) { Text(stringResource(R.string.coffeecapp_setup_start)) }
        }

        AdbGrantPhase.SEARCHING, AdbGrantPhase.PORT_FOUND -> {
            PairingStatus(
                text = if (phase == AdbGrantPhase.SEARCHING) {
                    stringResource(R.string.coffeecapp_setup_pairing_waiting)
                } else {
                    stringResource(R.string.coffeecapp_setup_pairing_found, discoveredPort ?: 0)
                },
            )
            if (codeRejected) {
                Text(
                    text = stringResource(R.string.coffeecapp_adb_invalid_code),
                    style = MaterialTheme.typography.bodySmall,
                    color = scheme.error,
                    modifier = Modifier.padding(horizontal = 4.dp),
                )
            }
            FilledTonalButton(
                onClick = onOpenDeveloperOptions,
                shapes = ButtonDefaults.shapes(),
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = ButtonDefaults.MediumContainerHeight),
            ) {
                Icon(
                    Icons.AutoMirrored.Outlined.OpenInNew,
                    contentDescription = null,
                    modifier = Modifier.size(18.dp),
                )
                Spacer(Modifier.size(8.dp))
                Text(stringResource(R.string.coffeecapp_setup_open_dev))
            }
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                if (phase == AdbGrantPhase.PORT_FOUND) {
                    TextButton(onClick = onManualCode) {
                        Text(stringResource(R.string.coffeecapp_setup_enter_code))
                    }
                } else {
                    Spacer(Modifier)
                }
                TextButton(onClick = onCancel) { Text(stringResource(R.string.coffeecapp_setup_stop)) }
            }
        }

        AdbGrantPhase.PAIRING -> PairingStatus(text = stringResource(R.string.coffeecapp_setup_pairing_active))

        AdbGrantPhase.ERROR -> {
            Surface(
                shape = RoundedCornerShape(20.dp),
                color = scheme.errorContainer,
                contentColor = scheme.onErrorContainer,
                modifier = Modifier.fillMaxWidth(),
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 16.dp, vertical = 12.dp),
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Icon(
                        Icons.Outlined.ErrorOutline,
                        contentDescription = null,
                        modifier = Modifier.size(20.dp),
                    )
                    Text(
                        text = message.ifBlank { stringResource(R.string.coffeecapp_setup_failed) },
                        style = MaterialTheme.typography.bodySmall,
                    )
                }
            }
            Button(
                colors = ConnectedButtonPairDefaults.primaryColors(),
                onClick = onStart,
                shapes = ButtonDefaults.shapes(),
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = ButtonDefaults.MediumContainerHeight),
            ) { Text(stringResource(R.string.coffeecapp_setup_retry)) }
        }

        AdbGrantPhase.GRANTED -> Unit
    }
}

/** What the pairing attempt is doing right now, with the expressive loading indicator. */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun PairingStatus(text: String) {
    val scheme = MaterialTheme.colorScheme
    Surface(
        shape = RoundedCornerShape(20.dp),
        color = scheme.surfaceContainerHighest,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            LoadingIndicator(modifier = Modifier.size(40.dp))
            Text(
                text = text,
                style = MaterialTheme.typography.bodyMedium,
                modifier = Modifier.weight(1f),
            )
        }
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

/** A tonal note above the steps (the own-phone warning). */
@Composable
private fun SetupNote(icon: ImageVector, text: String) {
    val scheme = MaterialTheme.colorScheme
    Surface(
        shape = RoundedCornerShape(20.dp),
        color = scheme.tertiaryContainer,
        contentColor = scheme.onTertiaryContainer,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 16.dp, vertical = 12.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(icon, contentDescription = null, modifier = Modifier.size(20.dp))
            Text(text = text, style = MaterialTheme.typography.bodySmall)
        }
    }
}

/**
 * The illustration at the top of a setup page, on a card like the step list below it.
 * [imageWidthFraction] keeps compact art from growing as large as the wide USB scene.
 */
@Composable
internal fun SetupIllustrationCard(painter: Painter, imageWidthFraction: Float = 1f) {
    Surface(
        shape = RoundedCornerShape(SETUP_STEP_OUTER_CORNER),
        color = MaterialTheme.colorScheme.surfaceContainerHigh,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Box(modifier = Modifier.padding(horizontal = 24.dp, vertical = 20.dp), contentAlignment = Alignment.Center) {
            Image(
                painter = painter,
                contentDescription = null,
                modifier = Modifier.fillMaxWidth(imageWidthFraction),
            )
        }
    }
}

private val SETUP_STEP_GAP = 3.dp
private val SETUP_STEP_OUTER_CORNER = 28.dp
private val SETUP_STEP_INNER_CORNER = 8.dp

/** Large corners only on the group's outside edges, so the steps read as one list. */
private fun setupStepShape(index: Int, count: Int): Shape {
    val top = if (index == 0) SETUP_STEP_OUTER_CORNER else SETUP_STEP_INNER_CORNER
    val bottom = if (index == count - 1) SETUP_STEP_OUTER_CORNER else SETUP_STEP_INNER_CORNER
    return RoundedCornerShape(topStart = top, topEnd = top, bottomStart = bottom, bottomEnd = bottom)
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
    shape: Shape,
    content: @Composable ColumnScope.() -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    // A finished step takes a light tint of the primary colour, so the list shows at a glance
    // what is left while staying in the palette's own hue.
    val container by animateColorAsState(
        targetValue = if (completed) {
            scheme.primary.copy(alpha = 0.16f).compositeOver(scheme.surfaceContainerHigh)
        } else {
            scheme.surfaceContainerHigh
        },
        label = "setup-step-container",
    )
    val onContainer = scheme.onSurface
    val chevronTurn by animateFloatAsState(
        targetValue = if (expanded) 180f else 0f,
        label = "setup-step-chevron",
    )

    Surface(
        shape = shape,
        color = container,
        contentColor = onContainer,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable(onClick = onToggle)
                    .padding(horizontal = 16.dp, vertical = 14.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                SetupStepBadge(number = number, completed = completed)
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = title,
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.SemiBold,
                    )
                    AnimatedVisibility(
                        visible = completed,
                        enter = fadeIn() + expandVertically(),
                        exit = fadeOut() + shrinkVertically(),
                    ) {
                        Text(
                            text = summary,
                            style = MaterialTheme.typography.bodySmall,
                            color = LocalContentColor.current.copy(alpha = 0.78f),
                        )
                    }
                }
                Icon(
                    imageVector = Icons.Outlined.ExpandMore,
                    contentDescription = null,
                    tint = LocalContentColor.current.copy(alpha = 0.7f),
                    modifier = Modifier.rotate(chevronTurn),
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

/** The step number, turning into a check on an expressive cookie shape once the step is done. */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun SetupStepBadge(number: Int, completed: Boolean) {
    val scheme = MaterialTheme.colorScheme
    val doneShape = MaterialShapes.Cookie9Sided.toShape()
    Surface(
        shape = if (completed) doneShape else CircleShape,
        color = if (completed) scheme.primary else scheme.primaryContainer,
        contentColor = if (completed) scheme.onPrimary else scheme.onPrimaryContainer,
    ) {
        Box(modifier = Modifier.size(36.dp), contentAlignment = Alignment.Center) {
            AnimatedContent(targetState = completed, label = "setup-step-badge") { done ->
                if (done) {
                    Icon(
                        Icons.Outlined.Check,
                        contentDescription = null,
                        modifier = Modifier.size(20.dp),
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
    }
}

/**
 * The Build number row of Samsung's Settings > About phone > Software information, cropped between
 * the kernel version above and SE for Android below, so it looks like what the user has to tap.
 * Every five seconds it plays seven quick presses, one per tap Android wants, then rests.
 */
@Composable
private fun BuildNumberHint() {
    val colors = if (LocalDarkTheme.current) SamsungRowColors.Dark else SamsungRowColors.Light
    val buildNumber = remember { fakeBuildNumber() }
    val kernelVersion = remember { fakeKernelVersion() }
    val press = remember { Animatable(0f) }
    val inspection = LocalInspectionMode.current
    LaunchedEffect(Unit) {
        // Previews show the row at rest, as in the screenshot it copies.
        while (!inspection) {
            repeat(BUILD_NUMBER_TAPS) {
                press.animateTo(1f, tween(140, easing = FastOutSlowInEasing))
                press.animateTo(0f, tween(290, easing = FastOutSlowInEasing))
            }
            delay(2_000)
        }
    }
    // Positions are the screenshot's, measured at 3.5 px per dp.
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .height(117.dp)
            .clip(RoundedCornerShape(16.dp))
            .background(colors.card),
    ) {
        SamsungDivider(y = 26.6.dp, color = colors.divider)
        SamsungDivider(y = 92.3.dp, color = colors.divider)
        SamsungRowText(kernelVersion, colors.summary, 12.sp, baseline = 10.6.dp)
        SamsungRowText(stringResource(R.string.coffeecapp_setup_build_number_next), colors.title, 18.sp, baseline = 122.5.dp)
        // Only the Build number row is pressed: its band between the dividers turns grey and its
        // text shrinks toward the row's centre.
        Box(
            modifier = Modifier
                .padding(top = BUILD_NUMBER_ROW_TOP)
                .fillMaxWidth()
                .height(BUILD_NUMBER_ROW_HEIGHT)
                .drawBehind { drawRect(colors.pressed.copy(alpha = press.value)) }
                .graphicsLayer {
                    val scale = 1f - 0.03f * press.value
                    scaleX = scale
                    scaleY = scale
                },
        ) {
            SamsungRowText(
                text = stringResource(R.string.coffeecapp_setup_build_number_hint),
                color = colors.title,
                size = 18.sp,
                baseline = 56.9.dp - BUILD_NUMBER_ROW_TOP,
            )
            SamsungRowText(buildNumber, colors.summary, 12.sp, baseline = 76.dp - BUILD_NUMBER_ROW_TOP)
        }
    }
}

/** The Build number row's band between its two dividers. */
private val BUILD_NUMBER_ROW_TOP = 27.6.dp
private val BUILD_NUMBER_ROW_HEIGHT = 64.7.dp

private const val BUILD_NUMBER_TAPS = 7

private enum class SamsungRowColors(val card: Color, val pressed: Color, val title: Color, val summary: Color, val divider: Color) {
    Dark(Color(0xFF1B1B1B), Color(0xFF38383B), Color(0xFFFCFCFF), Color(0xFFA3A3A7), Color(0xFF3A3A3D)),
    Light(Color(0xFFFCFCFC), Color(0xFFE0E0E3), Color(0xFF0A0A0A), Color(0xFF737377), Color(0xFFE4E4E7)),
}

/** One line of the row, with its first baseline at [baseline] from the tile's top. */
@Composable
private fun SamsungRowText(text: String, color: Color, size: TextUnit, baseline: Dp) {
    Text(
        text = text,
        color = color,
        // The platform's own typeface, so it renders in One UI's font on a Samsung phone.
        style = TextStyle(fontFamily = FontFamily.Default, fontSize = size),
        maxLines = 1,
        softWrap = false,
        modifier = Modifier
            .padding(start = 18.dp)
            .layout { measurable, constraints ->
                val placeable = measurable.measure(constraints.copy(minHeight = 0, maxHeight = Constraints.Infinity))
                layout(placeable.width, 0) {
                    placeable.place(0, baseline.roundToPx() - placeable[FirstBaseline])
                }
            },
    )
}

@Composable
private fun SamsungDivider(y: Dp, color: Color) {
    Box(
        modifier = Modifier
            .padding(start = 16.dp, top = y, end = 16.dp)
            .fillMaxWidth()
            .height(1.dp)
            .background(color),
    )
}

/** A build number shaped like a Galaxy S firmware's, made up so no real device's shows. */
private fun fakeBuildNumber(random: Random = Random.Default): String {
    fun letter() = ('A'..'Z').random(random)
    fun number(range: IntRange, width: Int) = range.random(random).toString().padStart(width, '0')
    val date = "2" + number(4..6, 1) + number(1..12, 2) + number(1..28, 2)
    val firmware = "S9" + number(10..29, 2) + "BXX" + listOf('S', 'U').random(random) +
        number(1..9, 1) + letter() + letter() + letter() + number(1..9, 1)
    return "${letter()}P${number(1..3, 1)}A.$date.0${number(0..29, 2)}.$firmware"
}

/** The tail of the kernel version row above: a build date, made up like the build number. */
private fun fakeKernelVersion(random: Random = Random.Default): String {
    val date = LocalDateTime.of(2025, 6, 1, 0, 0).plusSeconds(random.nextLong(0, 365L * 24 * 3600))
    return "#1 " + date.format(DateTimeFormatter.ofPattern("EEE MMM ppd HH:mm:ss 'UTC' yyyy", Locale.US))
}

/**
 * The end of the setup: sized to its content, so the sheet shrinks back from the full-height
 * steps to a normal height.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun CoffeecAppSetupSuccessBody(
    onDone: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val transition = rememberInfiniteTransition(label = "ready")
    val turn by transition.animateFloat(
        initialValue = 0f,
        targetValue = 360f,
        animationSpec = infiniteRepeatable(tween(16_000, easing = LinearEasing)),
        label = "ready-turn",
    )
    val cookie = MaterialShapes.Cookie9Sided.toShape()
    Column(
        modifier = modifier
            .fillMaxWidth()
            .padding(start = 24.dp, end = 24.dp, top = 32.dp, bottom = 24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Box(modifier = Modifier.size(104.dp), contentAlignment = Alignment.Center) {
            Box(
                modifier = Modifier
                    .matchParentSize()
                    .graphicsLayer { rotationZ = turn }
                    .clip(cookie)
                    .background(scheme.primaryContainer),
            )
            Icon(
                Icons.Outlined.Check,
                contentDescription = null,
                tint = scheme.onPrimaryContainer,
                modifier = Modifier.size(52.dp),
            )
        }
        Spacer(Modifier.height(24.dp))
        Text(
            text = stringResource(R.string.coffeecapp_setup_wizard_ready_title),
            style = MaterialTheme.typography.headlineSmallEmphasized,
            textAlign = TextAlign.Center,
        )
        Spacer(Modifier.height(8.dp))
        Text(
            text = stringResource(R.string.coffeecapp_setup_wizard_ready_body),
            style = MaterialTheme.typography.bodyMedium,
            color = scheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
        )
        Spacer(Modifier.height(28.dp))
        Button(
            colors = ConnectedButtonPairDefaults.primaryColors(),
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
                    colors = accentFieldColors(),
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

@Preview(
    name = "CoffeecApp wireless setup",
    widthDp = COFFEECAPP_PREVIEW_WIDTH,
    heightDp = 855,
    uiMode = Configuration.UI_MODE_NIGHT_YES or Configuration.UI_MODE_TYPE_NORMAL,
)
@Composable
private fun CoffeecAppWirelessSetupPreview() {
    CoffeecAppPreviewHost(dark = true) {
        CoffeecAppWirelessSetupContent(
            previewDevelopmentEnabled = false,
            previewNotificationsGranted = false,
            previewWirelessEnabled = false,
            previewPhase = AdbGrantPhase.IDLE,
        )
    }
}

@Preview(
    name = "CoffeecApp wireless setup, pairing",
    widthDp = COFFEECAPP_PREVIEW_WIDTH,
    heightDp = 975,
    uiMode = Configuration.UI_MODE_NIGHT_YES or Configuration.UI_MODE_TYPE_NORMAL,
)
@Composable
private fun CoffeecAppWirelessSetupPairingPreview() {
    CoffeecAppPreviewHost(dark = true) {
        CoffeecAppWirelessSetupContent(
            previewDevelopmentEnabled = true,
            previewNotificationsGranted = true,
            previewWirelessEnabled = true,
            previewPhase = AdbGrantPhase.PORT_FOUND,
            previewDiscoveredPort = 37_123,
        )
    }
}

@Preview(name = "CoffeecApp wireless setup, wrong code", widthDp = COFFEECAPP_PREVIEW_WIDTH, heightDp = 995)
@Composable
private fun CoffeecAppWirelessSetupWrongCodePreview() {
    CoffeecAppPreviewHost {
        CoffeecAppWirelessSetupContent(
            previewDevelopmentEnabled = true,
            previewNotificationsGranted = true,
            previewWirelessEnabled = false,
            previewPhase = AdbGrantPhase.PORT_FOUND,
            previewDiscoveredPort = 37_123,
            previewCodeRejected = true,
        )
    }
}

@Preview(
    name = "CoffeecApp setup ready",
    widthDp = COFFEECAPP_PREVIEW_WIDTH,
    uiMode = Configuration.UI_MODE_NIGHT_YES or Configuration.UI_MODE_TYPE_NORMAL,
)
@Composable
private fun CoffeecAppSetupSuccessPreview() {
    CoffeecAppPreviewHost(dark = true) {
        Surface(color = MaterialTheme.colorScheme.surfaceContainerLow) {
            CoffeecAppSetupSuccessBody(onDone = {})
        }
    }
}
