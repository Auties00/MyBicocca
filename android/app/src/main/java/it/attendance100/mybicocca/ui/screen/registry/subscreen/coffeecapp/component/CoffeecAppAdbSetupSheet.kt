package it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component

import android.os.Build
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowForward
import androidx.compose.material.icons.outlined.ChevronRight
import androidx.compose.material.icons.outlined.Shield
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.adb.AdbGrantController
import it.attendance100.mybicocca.core.adb.AdbGrantPhase
import it.attendance100.mybicocca.core.adb.AdbGrantState
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.ui.component.modal.ModalSheetController
import it.attendance100.mybicocca.ui.component.modal.PredictiveModalBottomSheet
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec
import it.attendance100.mybicocca.ui.component.modal.SheetPager
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

internal enum class CoffeecAppSetupPage { Chooser, Wireless, Manual }

private const val HEIGHT_MS = 260
private const val EXPAND_LEAD_MS = 110L
private const val COLLAPSE_LEAD_MS = 70L

/** Fixed values for the modal previews, where the real device checks are meaningless. */
internal data class CoffeecAppSetupPreview(
    val developmentEnabled: Boolean = false,
    val notificationsGranted: Boolean = false,
    val wirelessEnabled: Boolean = false,
    val granted: Boolean = false,
    val phase: AdbGrantPhase = AdbGrantPhase.IDLE,
)

/**
 * The one-time NFC-emulation authorisation. The modal opens at chooser height; picking a path
 * animates the same sheet to full height while its body slides over, and back returns both the
 * page and the height. This is the standard [SheetPager] motion used by the canteen menu.
 */
@Composable
internal fun CoffeecAppAdbSetupSheet(
    onDismiss: () -> Unit,
) {
    val context = LocalContext.current
    val grantState by AdbGrantState.state.collectAsStateWithLifecycle()
    val busy = grantState.phase == AdbGrantPhase.SEARCHING ||
        grantState.phase == AdbGrantPhase.PORT_FOUND ||
        grantState.phase == AdbGrantPhase.PAIRING
    var page by rememberSaveable { mutableStateOf(CoffeecAppSetupPage.Chooser) }
    var expanded by rememberSaveable { mutableStateOf(false) }
    var transitionJob by remember { mutableStateOf<Job?>(null) }
    val controller = remember { ModalSheetController() }
    val scope = rememberCoroutineScope()

    fun go(target: CoffeecAppSetupPage) {
        transitionJob?.cancel()
        if (target == CoffeecAppSetupPage.Chooser) {
            page = target
            transitionJob = scope.launch {
                delay(COLLAPSE_LEAD_MS)
                expanded = false
            }
        } else {
            // Start the height change immediately; the page follows a beat later so the sheet is
            // visibly growing before its body changes.
            expanded = true
            transitionJob = scope.launch {
                delay(EXPAND_LEAD_MS)
                page = target
            }
        }
    }

    fun close() {
        scope.launch {
            controller.hide()
            onDismiss()
        }
    }

    DisposableEffect(Unit) {
        onDispose {
            val phase = AdbGrantState.state.value.phase
            if (phase == AdbGrantPhase.SEARCHING ||
                phase == AdbGrantPhase.PORT_FOUND ||
                phase == AdbGrantPhase.PAIRING
            ) {
                AdbGrantController.stop(context)
            }
        }
    }

    PredictiveModalBottomSheet(
        onDismiss = onDismiss,
        controller = controller,
        confirmDismiss = { !busy },
    ) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .animateContentSize(tween(HEIGHT_MS, easing = FastOutSlowInEasing)),
        ) {
            CoffeecAppSetupPager(
                page = page,
                onPage = ::go,
                onClose = ::close,
                modifier = if (expanded) Modifier.fillMaxHeight() else Modifier,
            )
        }
    }
}

@Composable
internal fun CoffeecAppSetupPager(
    page: CoffeecAppSetupPage,
    onPage: (CoffeecAppSetupPage) -> Unit,
    onClose: () -> Unit,
    modifier: Modifier = Modifier,
    preview: CoffeecAppSetupPreview? = null,
) {
    val haptic = rememberHapticManager()
    SheetPager(
        page = page,
        depth = { if (it == CoffeecAppSetupPage.Chooser) 0 else 1 },
        backTo = if (page == CoffeecAppSetupPage.Chooser) null else CoffeecAppSetupPage.Chooser,
        onBack = { onPage(CoffeecAppSetupPage.Chooser) },
        modifier = modifier,
        morphHeight = false,
        header = { current ->
            when (current) {
                CoffeecAppSetupPage.Chooser -> SheetHeaderSpec(
                    title = stringResource(R.string.coffeecapp_setup_title),
                    subtitle = null,
                )

                CoffeecAppSetupPage.Wireless -> SheetHeaderSpec(
                    title = stringResource(R.string.coffeecapp_setup_title),
                    subtitle = stringResource(R.string.coffeecapp_setup_wireless_card_title),
                )

                CoffeecAppSetupPage.Manual -> SheetHeaderSpec(
                    title = stringResource(R.string.coffeecapp_setup_manual_title),
                    subtitle = null,
                )
            }
        },
    ) { current ->
        when (current) {
            CoffeecAppSetupPage.Chooser -> CoffeecAppSetupChooserContent(
                onWireless = {
                    haptic.tap()
                    onPage(CoffeecAppSetupPage.Wireless)
                },
                onManual = {
                    haptic.tap()
                    onPage(CoffeecAppSetupPage.Manual)
                },
            )

            CoffeecAppSetupPage.Wireless -> CoffeecAppWirelessSetupContent(
                onDone = onClose,
                previewDevelopmentEnabled = preview?.developmentEnabled,
                previewNotificationsGranted = preview?.notificationsGranted,
                previewWirelessEnabled = preview?.wirelessEnabled,
                previewGranted = preview?.granted,
                previewPhase = preview?.phase,
            )

            CoffeecAppSetupPage.Manual -> CoffeecAppManualSetupContent(
                onWireless = { onPage(CoffeecAppSetupPage.Wireless) },
                onDone = onClose,
                previewGranted = preview?.granted,
            )
        }
    }
}

@Composable
internal fun CoffeecAppSetupChooserContent(
    onWireless: () -> Unit,
    onManual: () -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .navigationBarsPadding()
            .padding(start = 20.dp, end = 20.dp, bottom = 20.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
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

@Composable
private fun CoffeecAppSetupPagerPreview(
    page: CoffeecAppSetupPage,
    preview: CoffeecAppSetupPreview = CoffeecAppSetupPreview(),
    dark: Boolean = false,
) {
    CoffeecAppPreviewHost(dark = dark) {
        val scheme = MaterialTheme.colorScheme
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(Color.Black.copy(alpha = if (dark) 0.32f else 0.18f))
                .padding(top = 48.dp),
        ) {
            Surface(
                modifier = Modifier
                    .align(Alignment.BottomCenter)
                    .fillMaxWidth(),
                shape = RoundedCornerShape(topStart = 28.dp, topEnd = 28.dp),
                color = scheme.surfaceContainerLow,
            ) {
                Column {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(top = 10.dp, bottom = 4.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        Box(
                            modifier = Modifier
                                .size(width = 36.dp, height = 4.dp)
                                .clip(CircleShape)
                                .background(scheme.onSurfaceVariant.copy(alpha = 0.4f)),
                        )
                    }
                    CoffeecAppSetupPager(
                        page = page,
                        onPage = {},
                        onClose = {},
                        preview = preview,
                    )
                }
            }
        }
    }
}

@Preview(name = "Coffee cApp setup — chooser", widthDp = COFFEECAPP_PREVIEW_WIDTH, heightDp = 760)
@Composable
private fun CoffeecAppSetupChooserSheetPreview() {
    CoffeecAppSetupPagerPreview(page = CoffeecAppSetupPage.Chooser)
}

@Preview(name = "Coffee cApp setup — chooser, dark", widthDp = COFFEECAPP_PREVIEW_WIDTH, heightDp = 760)
@Composable
private fun CoffeecAppSetupChooserSheetDarkPreview() {
    CoffeecAppSetupPagerPreview(page = CoffeecAppSetupPage.Chooser, dark = true)
}

@Preview(name = "Coffee cApp setup — wireless", widthDp = COFFEECAPP_PREVIEW_WIDTH, heightDp = 1_500)
@Composable
private fun CoffeecAppWirelessSheetPreview() {
    CoffeecAppSetupPagerPreview(
        page = CoffeecAppSetupPage.Wireless,
        preview = CoffeecAppSetupPreview(
            developmentEnabled = false,
            notificationsGranted = true,
            wirelessEnabled = false,
            granted = false,
            phase = AdbGrantPhase.IDLE,
        ),
    )
}

@Preview(name = "Coffee cApp setup — manual", widthDp = COFFEECAPP_PREVIEW_WIDTH, heightDp = 1_100)
@Composable
private fun CoffeecAppManualSheetPreview() {
    CoffeecAppSetupPagerPreview(page = CoffeecAppSetupPage.Manual)
}
