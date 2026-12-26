package it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component

import android.content.res.Configuration
import android.os.Build
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ChevronRight
import androidx.compose.material.icons.outlined.Shield
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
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
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.adb.AdbGrantController
import it.attendance100.mybicocca.core.adb.AdbGrantPhase
import it.attendance100.mybicocca.core.adb.AdbGrantState
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.ui.component.modal.ModalSheetController
import it.attendance100.mybicocca.ui.component.modal.PredictiveModalBottomSheet
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec
import it.attendance100.mybicocca.ui.component.modal.SheetHeight
import it.attendance100.mybicocca.ui.component.modal.SheetPager
import it.attendance100.mybicocca.ui.theme.LocalDarkTheme
import kotlinx.coroutines.launch

internal enum class CoffeecAppSetupPage { Chooser, Wireless, Manual, Ready }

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
 * page and the height. This is the standard [SheetPager] motion used by the canteen menu. Once the
 * permission is granted the sheet moves on to [CoffeecAppSetupPage.Ready], which shrinks back to
 * its own content.
 */
@Composable
fun CoffeecAppAdbSetupSheet(
    onDismiss: () -> Unit,
) {
    val context = LocalContext.current
    val grantState by AdbGrantState.state.collectAsStateWithLifecycle()
    val busy = grantState.phase == AdbGrantPhase.SEARCHING ||
        grantState.phase == AdbGrantPhase.PORT_FOUND ||
        grantState.phase == AdbGrantPhase.PAIRING
    var page by rememberSaveable { mutableStateOf(CoffeecAppSetupPage.Chooser) }
    val controller = remember { ModalSheetController() }
    val scope = rememberCoroutineScope()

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
        height = SheetHeight.WrapContent,
        controller = controller,
        confirmDismiss = { !busy },
    ) {
        CoffeecAppSetupPager(
            page = page,
            onPage = { page = it },
            onClose = ::close,
        )
    }
}

@Composable
internal fun CoffeecAppSetupPager(
    page: CoffeecAppSetupPage,
    onPage: (CoffeecAppSetupPage) -> Unit,
    onClose: () -> Unit,
    preview: CoffeecAppSetupPreview? = null,
) {
    val haptic = rememberHapticManager()
    val grantState by AdbGrantState.state.collectAsStateWithLifecycle()
    val granted = preview?.granted ?: grantState.isPermissionGranted
    LaunchedEffect(granted, page) {
        if (granted && page != CoffeecAppSetupPage.Ready) onPage(CoffeecAppSetupPage.Ready)
    }
    SheetPager(
        page = page,
        depth = {
            when (it) {
                CoffeecAppSetupPage.Chooser -> 0
                CoffeecAppSetupPage.Wireless, CoffeecAppSetupPage.Manual -> 1
                CoffeecAppSetupPage.Ready -> 2
            }
        },
        // Ready is the end of the flow: nothing behind it is worth going back to.
        backTo = when (page) {
            CoffeecAppSetupPage.Chooser, CoffeecAppSetupPage.Ready -> null
            CoffeecAppSetupPage.Wireless, CoffeecAppSetupPage.Manual -> CoffeecAppSetupPage.Chooser
        },
        onBack = { onPage(CoffeecAppSetupPage.Chooser) },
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

                CoffeecAppSetupPage.Ready -> null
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
                previewDevelopmentEnabled = preview?.developmentEnabled,
                previewNotificationsGranted = preview?.notificationsGranted,
                previewWirelessEnabled = preview?.wirelessEnabled,
                previewPhase = preview?.phase,
            )

            CoffeecAppSetupPage.Manual -> CoffeecAppManualSetupContent(
                onWireless = { onPage(CoffeecAppSetupPage.Wireless) },
                previewGranted = preview?.granted,
            )

            CoffeecAppSetupPage.Ready -> CoffeecAppSetupSuccessBody(
                onDone = {
                    haptic.tap()
                    onClose()
                },
                modifier = Modifier.navigationBarsPadding(),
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
    // primaryContainer is too saturated on a dark sheet: there the card only takes a light primary
    // tint over the neighbouring card's colour.
    val container = if (LocalDarkTheme.current) {
        scheme.primary.copy(alpha = 0.16f).compositeOver(scheme.surfaceContainerHigh)
    } else {
        scheme.primaryContainer
    }
    Surface(
        onClick = onClick,
        shape = RoundedCornerShape(30.dp),
        color = container,
        contentColor = if (LocalDarkTheme.current) scheme.onSurface else scheme.onPrimaryContainer,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Row(
            modifier = Modifier.padding(start = 18.dp, top = 18.dp, bottom = 18.dp, end = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Text(
                    text = stringResource(R.string.coffeecapp_setup_wireless_card_title),
                    style = MaterialTheme.typography.titleLargeEmphasized,
                    fontWeight = FontWeight.Bold,
                )
                Text(
                    text = stringResource(R.string.coffeecapp_setup_wireless_card_body),
                    style = MaterialTheme.typography.bodyMedium,
                    color = LocalContentColor.current.copy(alpha = 0.78f),
                )
            }
            Image(
                painter = painterResource(R.drawable.wireless_debugging),
                contentDescription = null,
                modifier = Modifier.height(88.dp),
            )
            Icon(
                Icons.Outlined.ChevronRight,
                contentDescription = null,
                tint = LocalContentColor.current.copy(alpha = 0.78f),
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
                painter = painterResource(R.drawable.usb_debugging),
                contentDescription = null,
                modifier = Modifier.height(56.dp),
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

@Preview(name = "CoffeecApp setup — chooser", widthDp = COFFEECAPP_PREVIEW_WIDTH, heightDp = 760)
@Composable
private fun CoffeecAppSetupChooserSheetPreview() {
    CoffeecAppSetupPagerPreview(page = CoffeecAppSetupPage.Chooser)
}

@Preview(name = "CoffeecApp setup — chooser, dark", uiMode = Configuration.UI_MODE_NIGHT_YES, widthDp = COFFEECAPP_PREVIEW_WIDTH, heightDp = 760)
@Composable
private fun CoffeecAppSetupChooserSheetDarkPreview() {
    CoffeecAppSetupPagerPreview(page = CoffeecAppSetupPage.Chooser, dark = true)
}

@Preview(name = "CoffeecApp setup — wireless", widthDp = COFFEECAPP_PREVIEW_WIDTH, heightDp = 1_500)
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

@Preview(name = "CoffeecApp setup — wireless, dark", uiMode = Configuration.UI_MODE_NIGHT_YES, widthDp = COFFEECAPP_PREVIEW_WIDTH, heightDp = 1_500)
@Composable
private fun CoffeecAppWirelessSheetDarkPreview() {
    CoffeecAppSetupPagerPreview(
        page = CoffeecAppSetupPage.Wireless,
        preview = CoffeecAppSetupPreview(notificationsGranted = true),
        dark = true,
    )
}

@Preview(name = "CoffeecApp setup — manual", widthDp = COFFEECAPP_PREVIEW_WIDTH, heightDp = 1_100)
@Composable
private fun CoffeecAppManualSheetPreview() {
    CoffeecAppSetupPagerPreview(page = CoffeecAppSetupPage.Manual)
}

@Preview(name = "CoffeecApp setup — manual, dark", uiMode = Configuration.UI_MODE_NIGHT_YES, widthDp = COFFEECAPP_PREVIEW_WIDTH, heightDp = 1_100)
@Composable
private fun CoffeecAppManualSheetDarkPreview() {
    CoffeecAppSetupPagerPreview(page = CoffeecAppSetupPage.Manual, dark = true)
}

@Preview(name = "CoffeecApp setup — ready", widthDp = COFFEECAPP_PREVIEW_WIDTH, heightDp = 760)
@Composable
private fun CoffeecAppReadySheetPreview() {
    CoffeecAppSetupPagerPreview(
        page = CoffeecAppSetupPage.Ready,
        preview = CoffeecAppSetupPreview(granted = true, phase = AdbGrantPhase.GRANTED),
    )
}

@Preview(name = "CoffeecApp setup — ready, dark", uiMode = Configuration.UI_MODE_NIGHT_YES, widthDp = COFFEECAPP_PREVIEW_WIDTH, heightDp = 760)
@Composable
private fun CoffeecAppReadySheetDarkPreview() {
    CoffeecAppSetupPagerPreview(
        page = CoffeecAppSetupPage.Ready,
        preview = CoffeecAppSetupPreview(granted = true, phase = AdbGrantPhase.GRANTED),
        dark = true,
    )
}
