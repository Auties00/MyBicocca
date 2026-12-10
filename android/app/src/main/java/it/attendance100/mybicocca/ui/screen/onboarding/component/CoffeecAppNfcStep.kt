package it.attendance100.mybicocca.ui.screen.onboarding.component

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.Nfc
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
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.adb.AdbGrantState
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingTestTags
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component.CoffeecAppAdbSetupSheet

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
            ServiceIconHero(
                icon = if (granted) Icons.Outlined.CheckCircle else Icons.Outlined.Nfc,
                shape = MaterialShapes.Sunny.toShape(),
            )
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
