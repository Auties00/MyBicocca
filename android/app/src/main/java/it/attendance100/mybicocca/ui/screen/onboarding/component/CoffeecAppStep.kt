package it.attendance100.mybicocca.ui.screen.onboarding.component

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.Coffee
import androidx.compose.material.icons.outlined.Nfc
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialShapes
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.toShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.adb.AdbGrantState
import it.attendance100.mybicocca.core.os.DeviceType
import it.attendance100.mybicocca.core.os.LocalDeviceType
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingTestTags
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component.CoffeecAppAdbSetupSheet

/**
 * Coffee cApp onboarding step: a normal service page with a Setup / Not now choice. The technical
 * Wireless Debugging instructions live in [CoffeecAppAdbSetupSheet], opened only after Setup.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun CoffeecAppStepPage(
    applySystemBarPadding: Boolean,
    showTourMedia: Boolean,
    onContinue: () -> Unit,
    onSkip: () -> Unit,
    modifier: Modifier = Modifier,
    grantedOverride: Boolean? = null,
) {
    val context = androidx.compose.ui.platform.LocalContext.current
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    val grantState by AdbGrantState.state.collectAsStateWithLifecycle()
    var showSetup by remember { mutableStateOf(false) }
    val granted = grantedOverride
        ?: (grantState.isPermissionGranted || AdbGrantState.isPermissionGranted(context))

    LaunchedEffect(Unit) { AdbGrantState.refreshPermission(context) }
    DisposableEffect(lifecycle) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) AdbGrantState.refreshPermission(context)
        }
        lifecycle.addObserver(observer)
        onDispose { lifecycle.removeObserver(observer) }
    }

    OnboardingUnifiedStepLayout(
        applySystemBarPadding = applySystemBarPadding,
        modifier = modifier,
        hero = {
            if (showTourMedia) {
                CoffeecAppPreviewScene(deviceType = LocalDeviceType.current)
            } else {
                ServiceIconHero(
                    icon = if (granted) Icons.Outlined.CheckCircle else Icons.Outlined.Nfc,
                    shape = MaterialShapes.Sunny.toShape(),
                )
            }
        },
        copy = {
            Column(
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier.fillMaxWidth(),
            ) {
                CenteredServiceStepCopy(
                    title = stringResource(R.string.coffeecapp_onboarding_title),
                    body = stringResource(R.string.coffeecapp_onboarding_body),
                )
                if (granted) {
                    Text(
                        text = stringResource(R.string.coffeecapp_onboarding_ready),
                        style = MaterialTheme.typography.labelLarge,
                        color = MaterialTheme.colorScheme.primary,
                    )
                }
            }
        },
        bottomActions = {
            OnboardingSegmentedActionRow(
                primaryText = stringResource(
                    if (granted) R.string.coffeecapp_onboarding_continue
                    else R.string.coffeecapp_onboarding_setup,
                ),
                primaryLeadingIcon = if (granted) Icons.Outlined.CheckCircle else Icons.Outlined.Nfc,
                primaryTestTag = OnboardingTestTags.COFFEECAPP_SETUP,
                onPrimaryClick = {
                    if (granted) onContinue() else showSetup = true
                },
                secondaryText = stringResource(R.string.coffeecapp_onboarding_later),
                onSecondaryClick = onSkip,
                secondaryTestTag = OnboardingTestTags.COFFEECAPP_SKIP,
            )
        },
    )

    if (showSetup) {
        CoffeecAppAdbSetupSheet(onDismiss = { showSetup = false })
    }
}

@Composable
private fun CoffeecAppPreviewScene(
    modifier: Modifier = Modifier,
    deviceType: DeviceType = LocalDeviceType.current,
) {
    OnboardingDeviceFrame(deviceType = deviceType, modifier = modifier) {
        VirtualDeviceViewport(deviceType = deviceType) {
            PreviewSubPageShell(title = stringResource(R.string.coffeecapp_title)) {
                Column(
                    modifier = Modifier.padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Surface(
                        shape = RoundedCornerShape(26.dp),
                        color = MaterialTheme.colorScheme.primaryContainer,
                        contentColor = MaterialTheme.colorScheme.onPrimaryContainer,
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Column(modifier = Modifier.padding(18.dp)) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Icon(Icons.Outlined.Coffee, contentDescription = null, modifier = Modifier.size(20.dp))
                                Text(
                                    text = stringResource(R.string.coffeecapp_wallet_title),
                                    style = MaterialTheme.typography.labelLarge,
                                    modifier = Modifier.padding(start = 8.dp),
                                )
                            }
                            Spacer(Modifier.height(8.dp))
                            Text(
                                text = "€ 2,85",
                                fontSize = 32.sp,
                                lineHeight = 36.sp,
                                fontWeight = FontWeight.Bold,
                            )
                        }
                    }
                    Surface(
                        shape = RoundedCornerShape(20.dp),
                        color = MaterialTheme.colorScheme.surfaceContainerHigh,
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Row(
                            modifier = Modifier.padding(14.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Icon(
                                Icons.Outlined.Nfc,
                                contentDescription = null,
                                tint = MaterialTheme.colorScheme.primary,
                                modifier = Modifier.size(24.dp),
                            )
                            Column(modifier = Modifier.padding(start = 10.dp)) {
                                Text(
                                    text = stringResource(R.string.coffeecapp_tag_title),
                                    style = MaterialTheme.typography.titleSmall,
                                )
                                Text(
                                    text = "04 12 34 56 78 9A BC",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                        }
                    }
                    Surface(
                        shape = RoundedCornerShape(20.dp),
                        color = MaterialTheme.colorScheme.tertiaryContainer,
                        contentColor = MaterialTheme.colorScheme.onTertiaryContainer,
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Row(
                            modifier = Modifier.padding(14.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Icon(Icons.Outlined.Nfc, contentDescription = null, modifier = Modifier.size(20.dp))
                            Text(
                                text = stringResource(R.string.coffeecapp_emulate_active),
                                style = MaterialTheme.typography.bodyMedium,
                                fontWeight = FontWeight.SemiBold,
                                modifier = Modifier.padding(start = 8.dp),
                            )
                        }
                    }
                    Surface(
                        shape = RoundedCornerShape(20.dp),
                        color = MaterialTheme.colorScheme.surfaceContainerLow,
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Row(
                            modifier = Modifier.padding(14.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Icon(
                                Icons.Outlined.Coffee,
                                contentDescription = null,
                                tint = MaterialTheme.colorScheme.primary,
                                modifier = Modifier.size(24.dp),
                            )
                            Column(modifier = Modifier.padding(start = 10.dp)) {
                                Text(
                                    text = stringResource(R.string.coffeecapp_action_dispenser_title),
                                    style = MaterialTheme.typography.titleSmall,
                                )
                                Text(
                                    text = stringResource(R.string.coffeecapp_action_dispenser_body),
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@OnboardingScreenPreviews
@Composable
private fun CoffeecAppStepPreview() {
    OnboardingPreviewTheme {
        CoffeecAppStepPage(
            applySystemBarPadding = false,
            showTourMedia = true,
            onContinue = {},
            onSkip = {},
            grantedOverride = false,
        )
    }
}

@OnboardingScreenPreviews
@Composable
private fun CoffeecAppStepReadyPreview() {
    OnboardingPreviewTheme {
        CoffeecAppStepPage(
            applySystemBarPadding = false,
            showTourMedia = true,
            onContinue = {},
            onSkip = {},
            grantedOverride = true,
        )
    }
}
