package it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.os.Build
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.requiredHeight
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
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
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import it.attendance100.mybicocca.ui.component.button.ConnectedButtonPairDefaults
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.ui.component.brand.anyPainterResource
import it.attendance100.mybicocca.core.adb.AdbGrantState
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.ui.component.button.TextButton
import it.attendance100.mybicocca.ui.component.modal.LocalSheetPageMaxHeight
import kotlinx.coroutines.delay
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.material3.ripple
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.graphics.graphicsLayer

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun CoffeecAppManualSetupContent(
    onWireless: () -> Unit,
    previewGranted: Boolean? = null,
) {
    val context = LocalContext.current
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    var granted by remember {
        mutableStateOf(previewGranted ?: AdbGrantState.isPermissionGranted(context))
    }
    var checkAttempted by remember { mutableStateOf(false) }
    var copyCount by remember { mutableIntStateOf(0) }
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

    val pageHeight = LocalSheetPageMaxHeight.current
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .then(
                if (pageHeight != null) Modifier.requiredHeight(pageHeight)
                else Modifier.fillMaxHeight(),
            )
            .verticalScroll(rememberScrollState())
            .navigationBarsPadding()
            .padding(start = 20.dp, end = 20.dp, bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(
            text = stringResource(R.string.coffeecapp_setup_manual_intro),
            style = MaterialTheme.typography.bodyMedium,
            color = scheme.onSurfaceVariant,
        )
        SetupIllustrationCard(
            painter = anyPainterResource(R.drawable.usb_debugging_computer_logo),
            imageWidthFraction = 0.8f,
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
            CopyableCommand(
                command = command,
                copyCount = copyCount,
                onCopy = {
                    haptic.tap()
                    clipboard.setPrimaryClip(ClipData.newPlainText("MyBicocca adb command", command))
                    copyCount++
                },
            )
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
                colors = ConnectedButtonPairDefaults.primaryColors(),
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

/**
 * The adb command on the sheet's own colour, the pairing the crash screen uses for its log. A tap
 * or a long press anywhere copies it: the block dips, flashes the primary colour and swaps its copy
 * icon for a check.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun CopyableCommand(command: String, copyCount: Int, onCopy: () -> Unit) {
    val scheme = MaterialTheme.colorScheme
    val interaction = remember { MutableInteractionSource() }
    val pressed by interaction.collectIsPressedAsState()
    val scale by animateFloatAsState(
        targetValue = if (pressed) 0.97f else 1f,
        animationSpec = spring(dampingRatio = Spring.DampingRatioMediumBouncy, stiffness = Spring.StiffnessMedium),
        label = "command-press",
    )
    val flash = remember { Animatable(0f) }
    var showCheck by remember { mutableStateOf(false) }
    LaunchedEffect(copyCount) {
        if (copyCount == 0) return@LaunchedEffect
        showCheck = true
        flash.snapTo(1f)
        flash.animateTo(0f, tween(700))
        delay(1_100)
        showCheck = false
    }
    val copyLabel = stringResource(R.string.coffeecapp_setup_copy_command)
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .graphicsLayer {
                scaleX = scale
                scaleY = scale
            }
            .clip(RoundedCornerShape(16.dp))
            .drawBehind { drawRect(scheme.primary.copy(alpha = 0.16f * flash.value).compositeOver(scheme.surface)) }
            .combinedClickable(
                interactionSource = interaction,
                indication = ripple(),
                onClickLabel = copyLabel,
                onLongClickLabel = copyLabel,
                onLongClick = onCopy,
                onClick = onCopy,
            )
            .padding(start = 14.dp, top = 12.dp, end = 12.dp, bottom = 12.dp),
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Text(
            // Zero-width spaces after the dots let a line break inside the package and permission
            // names instead of mid-word; the copied text has none.
            text = command.replace(".", ".${Char(0x200B)}"),
            style = MaterialTheme.typography.bodySmall,
            fontFamily = FontFamily.Monospace,
            color = scheme.onSurfaceVariant,
            modifier = Modifier.weight(1f),
        )
        AnimatedContent(
            targetState = showCheck,
            transitionSpec = { (scaleIn() + fadeIn()) togetherWith (scaleOut() + fadeOut()) },
            label = "copy-icon",
        ) { done ->
            Icon(
                imageVector = if (done) Icons.Outlined.Check else Icons.Outlined.ContentCopy,
                contentDescription = null,
                tint = if (done) scheme.primary else scheme.onSurfaceVariant,
                modifier = Modifier.size(18.dp),
            )
        }
    }
}

@Preview(name = "CoffeecApp manual setup", widthDp = COFFEECAPP_PREVIEW_WIDTH, heightDp = 900)
@Composable
private fun CoffeecAppManualSetupPreview() {
    CoffeecAppPreviewHost {
        CoffeecAppManualSetupContent(
            onWireless = {},
            previewGranted = false,
        )
    }
}
