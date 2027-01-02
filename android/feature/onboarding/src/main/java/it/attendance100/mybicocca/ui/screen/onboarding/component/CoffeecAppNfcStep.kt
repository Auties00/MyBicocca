package it.attendance100.mybicocca.ui.screen.onboarding.component

import androidx.compose.animation.core.FastOutSlowInEasing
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
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Icon
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalInspectionMode
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component.CoffeecAppFobArt
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.Nfc
import androidx.compose.material.icons.outlined.Schedule
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.MaterialShapes
import androidx.compose.material3.MaterialTheme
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
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.adb.AdbGrantState
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingTestTags
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component.CoffeecAppAdbSetupSheet
import it.attendance100.mybicocca.ui.theme.accentText

/**
 * The tag emulation setup, shown only after the CoffeecApp sign-in: a Setup / Not now choice. The
 * technical Wireless Debugging instructions live in [CoffeecAppAdbSetupSheet], opened only after
 * Setup.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun CoffeecAppNfcStepPage(
    applySystemBarPadding: Boolean,
    onContinue: () -> Unit,
    onSkip: () -> Unit,
    modifier: Modifier = Modifier,
    grantedOverride: Boolean? = null,
) {
    val context = androidx.compose.ui.platform.LocalContext.current
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    val grantState by AdbGrantState.state.collectAsStateWithLifecycle()
    var showSetup by rememberSaveable { mutableStateOf(false) }
    val granted = grantedOverride
        ?: (grantState.isPermissionGranted || AdbGrantState.isPermissionGranted(context))
    val wasAlreadyReady = remember { granted }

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
            CoffeecAppNfcFobHero(granted = granted)
        },
        copy = {
            Column(
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier.fillMaxWidth(),
            ) {
                CenteredServiceStepCopy(
                    title = stringResource(R.string.coffeecapp_onboarding_nfc_title),
                    body = stringResource(R.string.coffeecapp_onboarding_nfc_body),
                )
                if (granted) {
                    Text(
                        text = stringResource(
                            if (wasAlreadyReady) R.string.coffeecapp_onboarding_already_ready
                            else R.string.coffeecapp_onboarding_ready,
                        ),
                        style = if (wasAlreadyReady) {
                            MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.SemiBold)
                        } else {
                            MaterialTheme.typography.labelLarge
                        },
                        color = MaterialTheme.colorScheme.accentText(),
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
                secondaryText = if (granted) null else stringResource(R.string.coffeecapp_onboarding_later),
                secondaryLeadingIcon = Icons.Outlined.Schedule,
                onSecondaryClick = onSkip,
                secondaryTestTag = OnboardingTestTags.COFFEECAPP_SKIP,
            )
        },
    )

    if (showSetup) {
        CoffeecAppAdbSetupSheet(onDismiss = { showSetup = false })
    }
}


@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun CoffeecAppNfcFobHero(
    granted: Boolean,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val inspection = LocalInspectionMode.current
    val motion = rememberOnboardingFloatMotion()
    val pulse = if (inspection) {
        0.45f
    } else {
        rememberInfiniteTransition(label = "coffeecapp_nfc_hero").animateFloat(
            initialValue = 0f,
            targetValue = 1f,
            animationSpec = infiniteRepeatable(
                animation = tween(durationMillis = 2_000, easing = LinearEasing),
                repeatMode = RepeatMode.Restart,
            ),
            label = "coffeecapp_nfc_pulse",
        ).value
    }

    Box(
        modifier = modifier.fillMaxSize(),
        contentAlignment = Alignment.Center,
    ) {
        Box(
            modifier = Modifier
                .size(210.dp)
                .onboardingFloatLayer(motion, depth = -0.45f, spinDirection = -1f, driftDp = 3f, perspectiveTiltDegrees = 3f)
                .clip(MaterialShapes.Sunny.toShape())
                .background(scheme.primaryContainer.copy(alpha = 0.24f)),
        )

        if (!granted) {
            Canvas(
                modifier = Modifier
                    .size(220.dp)
                    .onboardingFloatLayer(motion, depth = 0.6f, phaseOffset = 1.1f, driftDp = 3f, perspectiveTiltDegrees = 4f),
            ) {
                val stroke = Stroke(width = 2.5.dp.toPx())
                repeat(3) { index ->
                    val phase = (pulse + index / 3f) % 1f
                    val radius = size.minDimension * (0.24f + 0.26f * phase)
                    val alpha = (1f - phase).coerceIn(0f, 1f) * 0.5f
                    drawCircle(
                        color = scheme.primary.copy(alpha = alpha),
                        radius = radius,
                        style = stroke,
                    )
                }
            }
        }

        CoffeecAppFobArt(
            modifier = Modifier
                .height(176.dp)
                .onboardingFloatLayer(motion, depth = 1.15f, baseRotationZ = -4f, phaseOffset = 2.4f, driftDp = 5f, perspectiveTiltDegrees = 9f),
        )

        if (granted) {
            Box(
                modifier = Modifier
                    .offset(x = 56.dp, y = (-56).dp)
                    .size(44.dp)
                    .onboardingFloatLayer(motion, depth = 1.35f, phaseOffset = 3.8f, driftDp = 5f)
                    .clip(CircleShape)
                    .background(scheme.primary),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    imageVector = Icons.Outlined.CheckCircle,
                    contentDescription = null,
                    tint = scheme.onPrimary,
                    modifier = Modifier.size(26.dp),
                )
            }
        }
    }
}

@OnboardingScreenPreviews
@Composable
private fun CoffeecAppNfcStepPreview() {
    OnboardingPreviewTheme {
        CoffeecAppNfcStepPage(
            applySystemBarPadding = false,
            onContinue = {},
            onSkip = {},
            grantedOverride = false,
        )
    }
}

@OnboardingScreenPreviews
@Composable
private fun CoffeecAppNfcStepReadyPreview() {
    OnboardingPreviewTheme {
        CoffeecAppNfcStepPage(
            applySystemBarPadding = false,
            onContinue = {},
            onSkip = {},
            grantedOverride = true,
        )
    }
}
