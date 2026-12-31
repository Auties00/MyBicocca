package it.attendance100.mybicocca.ui.component.scanner

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import androidx.camera.core.ExperimentalGetImage
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import androidx.camera.view.CameraController
import androidx.camera.view.LifecycleCameraController
import androidx.camera.view.PreviewView
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Keyboard
import androidx.compose.material.icons.outlined.NoPhotography
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.google.mlkit.vision.barcode.BarcodeScannerOptions
import com.google.mlkit.vision.barcode.BarcodeScanning
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.common.InputImage
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.ui.component.button.TextButton
import it.attendance100.mybicocca.ui.component.input.accentFieldColors
import it.attendance100.mybicocca.ui.component.permission.rememberPermissionRequest

/**
 * Copy and action labels for the optional manual-entry fallback dialog inside [QrScannerScreen].
 * Each feature passes its own domain copy rather than sharing a single hard-coded prompt.
 */
@Immutable
data class QrScannerManualEntry(
    val title: String,
    val description: String,
    val fieldLabel: String,
    val confirmLabel: String,
    val contentDescription: String = title,
)

/**
 * Reusable full-screen QR scanner dialog: hosts the live camera preview under an animated
 * corner-bracket reticle with a sweeping scan line, a bottom [hint] pill, a close button, and
 * optionally a manual-entry button configured by [manualEntry]. Reports the first decoded payload
 * (or manually submitted text) exactly once via [onResult].
 */
@OptIn(ExperimentalGetImage::class)
@Composable
fun QrScannerScreen(
    hint: String,
    onResult: (String) -> Unit,
    onClose: () -> Unit,
    manualEntry: QrScannerManualEntry? = null,
) {
    Dialog(
        onDismissRequest = onClose,
        properties = DialogProperties(usePlatformDefaultWidth = false, dismissOnClickOutside = false),
    ) {
        val context = LocalContext.current
        val lifecycleOwner = LocalLifecycleOwner.current
        var hasPermission by remember { mutableStateOf(context.hasCameraPermission()) }
        var consumed by remember { mutableStateOf(false) }
        var showManualDialog by remember { mutableStateOf(false) }

        val camera = rememberPermissionRequest(listOf(Manifest.permission.CAMERA)) { granted -> hasPermission = granted }

        // Asks on open, unless the system has stopped asking: then the page offers settings instead.
        DisposableEffect(Unit) {
            if (!hasPermission && !camera.blocked) camera.launch()
            onDispose {}
        }
        LifecycleResumeEffect(Unit) {
            hasPermission = context.hasCameraPermission()
            onPauseOrDispose { }
        }

        val controller = remember(hasPermission) {
            if (!hasPermission) {
                null
            } else {
                LifecycleCameraController(context).apply {
                    setEnabledUseCases(CameraController.IMAGE_ANALYSIS)
                    setImageAnalysisAnalyzer(
                        ContextCompat.getMainExecutor(context),
                        QrAnalyzer { raw ->
                            if (!consumed) {
                                consumed = true
                                onResult(raw)
                            }
                        },
                    )
                }
            }
        }

        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(Color.Black),
        ) {
            if (controller != null) {
                AndroidView(
                    modifier = Modifier.fillMaxSize(),
                    factory = { ctx ->
                        PreviewView(ctx).apply {
                            this.controller = controller
                            scaleType = PreviewView.ScaleType.FILL_CENTER
                        }
                    },
                )
                DisposableEffect(controller, lifecycleOwner) {
                    controller.bindToLifecycle(lifecycleOwner)
                    onDispose { controller.unbind() }
                }
                ScannerReticle()
                ScannerHint(hint)
            } else {
                PermissionDenied(blocked = camera.blocked, onRequest = camera::launch)
            }

            ScannerTopBar(
                manualEntryContentDescription = manualEntry?.contentDescription,
                onManualEntry = if (manualEntry != null) {
                    { showManualDialog = true }
                } else {
                    null
                },
                onClose = onClose,
                modifier = Modifier.align(Alignment.TopStart),
            )
        }

        if (showManualDialog && manualEntry != null) {
            ManualEntryDialog(
                config = manualEntry,
                onSubmit = { value ->
                    showManualDialog = false
                    if (!consumed) {
                        consumed = true
                        onResult(value)
                    }
                },
                onDismiss = { showManualDialog = false },
            )
        }
    }
}

/**
 * Manual fallback for QR payloads that won't scan: the typed value goes through the exact same
 * [QrScannerScreen] result callback as a decoded QR code.
 */
@Composable
private fun ManualEntryDialog(
    config: QrScannerManualEntry,
    onSubmit: (String) -> Unit,
    onDismiss: () -> Unit,
) {
    var value by remember { mutableStateOf("") }
    val focusRequester = remember { FocusRequester() }
    val haptic = rememberHapticManager()
    LaunchedEffect(Unit) { focusRequester.requestFocus() }

    AlertDialog(
        onDismissRequest = onDismiss,
        icon = { Icon(Icons.Outlined.Keyboard, contentDescription = null) },
        title = { Text(config.title) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                Text(config.description)
                OutlinedTextField(
                    value = value,
                    onValueChange = { value = it },
                    modifier = Modifier
                        .fillMaxWidth()
                        .focusRequester(focusRequester),
                    label = { Text(config.fieldLabel) },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
                    keyboardActions = KeyboardActions(
                        onDone = { if (value.isNotBlank()) onSubmit(value.trim()) },
                    ),
                    colors = accentFieldColors(),
                )
            }
        },
        confirmButton = {
            TextButton(
                enabled = value.isNotBlank(),
                onClick = { haptic.tap(); onSubmit(value.trim()) },
            ) { Text(config.confirmLabel) }
        },
        dismissButton = {
            TextButton(onClick = { haptic.tap(); onDismiss() }) { Text(stringResource(R.string.common_cancel)) }
        },
    )
}

@OptIn(ExperimentalGetImage::class)
private class QrAnalyzer(private val onQr: (String) -> Unit) : ImageAnalysis.Analyzer {
    private val scanner = BarcodeScanning.getClient(
        BarcodeScannerOptions.Builder()
            .setBarcodeFormats(Barcode.FORMAT_QR_CODE)
            .build(),
    )

    override fun analyze(imageProxy: ImageProxy) {
        val mediaImage = imageProxy.image
        if (mediaImage == null) {
            imageProxy.close()
            return
        }
        val input = InputImage.fromMediaImage(mediaImage, imageProxy.imageInfo.rotationDegrees)
        scanner.process(input)
            .addOnSuccessListener { barcodes ->
                barcodes.firstNotNullOfOrNull { it.rawValue }?.let(onQr)
            }
            .addOnCompleteListener { imageProxy.close() }
    }
}

@Composable
private fun ScannerReticle() {
    val transition = rememberInfiniteTransition(label = "reticle")
    val sweep by transition.animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(
            animation = tween(1700, easing = LinearEasing),
            repeatMode = RepeatMode.Reverse,
        ),
        label = "sweep",
    )
    val accent = MaterialTheme.colorScheme.primary
    val frame = Color.White

    Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
        Canvas(modifier = Modifier.size(264.dp)) {
            val cornerRadius = CornerRadius(40f, 40f)
            val bracket = size.minDimension * 0.22f
            val stroke = 10f

            drawRoundRect(
                color = frame.copy(alpha = 0.35f),
                cornerRadius = cornerRadius,
                style = Stroke(width = 4f),
            )

            val corners = listOf(
                Offset(0f, 0f) to listOf(Offset(0f, bracket), Offset(bracket, 0f)),
                Offset(size.width, 0f) to listOf(Offset(size.width, bracket), Offset(size.width - bracket, 0f)),
                Offset(0f, size.height) to listOf(Offset(0f, size.height - bracket), Offset(bracket, size.height)),
                Offset(size.width, size.height) to listOf(
                    Offset(size.width, size.height - bracket),
                    Offset(size.width - bracket, size.height),
                ),
            )
            corners.forEach { (corner, arms) ->
                arms.forEach { arm ->
                    drawLine(accent, corner, arm, strokeWidth = stroke, cap = StrokeCap.Round)
                }
            }

            val y = bracket + (size.height - 2 * bracket) * sweep
            drawLine(
                color = accent,
                start = Offset(bracket * 0.6f, y),
                end = Offset(size.width - bracket * 0.6f, y),
                strokeWidth = 6f,
                cap = StrokeCap.Round,
            )
        }
    }
}

@Composable
private fun ScannerHint(text: String) {
    Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.BottomCenter) {
        Text(
            text = text,
            color = Color.White,
            style = MaterialTheme.typography.titleMedium,
            fontWeight = FontWeight.SemiBold,
            textAlign = TextAlign.Center,
            modifier = Modifier
                .padding(bottom = 64.dp)
                .background(Color.Black.copy(alpha = 0.45f), RoundedCornerShape(percent = 50))
                .padding(horizontal = 20.dp, vertical = 10.dp),
        )
    }
}

@Composable
private fun ScannerTopBar(
    manualEntryContentDescription: String?,
    onManualEntry: (() -> Unit)?,
    onClose: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val haptic = rememberHapticManager()
    Row(
        modifier = modifier
            .fillMaxWidth()
            .statusBarsPadding()
            .padding(horizontal = 12.dp, vertical = 8.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        IconButton(
            onClick = { haptic.tap(); onClose() },
            colors = IconButtonDefaults.iconButtonColors(
                containerColor = Color.Black.copy(alpha = 0.45f),
                contentColor = Color.White,
            ),
        ) {
            Icon(Icons.Outlined.Close, contentDescription = stringResource(R.string.common_close))
        }

        if (onManualEntry != null) {
            IconButton(
                onClick = { haptic.tap(); onManualEntry() },
                colors = IconButtonDefaults.iconButtonColors(
                    containerColor = Color.Black.copy(alpha = 0.45f),
                    contentColor = Color.White,
                ),
            ) {
                Icon(
                    Icons.Outlined.Keyboard,
                    contentDescription = manualEntryContentDescription,
                )
            }
        }
    }
}

@Composable
private fun PermissionDenied(blocked: Boolean, onRequest: () -> Unit) {
    val haptic = rememberHapticManager()
    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(32.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Icon(
            imageVector = Icons.Outlined.NoPhotography,
            contentDescription = null,
            tint = Color.White,
            modifier = Modifier.size(56.dp),
        )
        Spacer(Modifier.height(16.dp))
        Text(
            text = stringResource(R.string.qr_scanner_camera_needed),
            color = Color.White,
            style = MaterialTheme.typography.bodyLarge,
            textAlign = TextAlign.Center,
        )
        Spacer(Modifier.height(20.dp))
        Button(onClick = { haptic.tap(); onRequest() }) {
            Text(stringResource(if (blocked) R.string.permission_open_settings else R.string.qr_scanner_allow_camera))
        }
    }
}

private fun Context.hasCameraPermission(): Boolean =
    ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED
