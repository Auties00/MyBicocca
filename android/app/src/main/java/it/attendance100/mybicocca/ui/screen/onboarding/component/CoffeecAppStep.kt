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
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.os.DeviceType
import it.attendance100.mybicocca.core.os.LocalDeviceType
import it.attendance100.mybicocca.ui.component.credentials.SavePasswordPromptEffect
import it.attendance100.mybicocca.ui.component.modal.ModalSheetController
import it.attendance100.mybicocca.ui.component.modal.PredictiveModalBottomSheet
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec
import it.attendance100.mybicocca.ui.component.modal.SheetPage
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingTestTags
import it.attendance100.mybicocca.ui.screen.onboarding.ServiceConnectionState
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppLoginError
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component.CoffeecAppLoginPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component.CoffeecAppForgotPasswordHeaderAction

/**
 * Connects the CoffeecApp account; the sign-in form is the registry's, in [CoffeecAppLoginModalSheet].
 * Once signed in, the flow goes on to the tag emulation setup in [CoffeecAppNfcStepPage].
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun CoffeecAppStepPage(
    applySystemBarPadding: Boolean,
    showTourMedia: Boolean,
    connected: Boolean,
    onSignIn: () -> Unit,
    onContinue: () -> Unit,
    onSkip: () -> Unit,
    modifier: Modifier = Modifier,
) {
    OnboardingUnifiedStepLayout(
        applySystemBarPadding = applySystemBarPadding,
        modifier = modifier,
        hero = {
            if (showTourMedia) {
                CoffeecAppPreviewScene(deviceType = LocalDeviceType.current)
            } else {
                ServiceIconHero(icon = Icons.Outlined.Coffee, shape = MaterialShapes.Sunny.toShape())
            }
        },
        copy = {
            CenteredServiceStepCopy(
                title = stringResource(R.string.coffeecapp_onboarding_title),
                body = stringResource(R.string.coffeecapp_onboarding_body),
            )
        },
        bottomActions = {
            // Back on this step after signing in: the sign-in is kept, so only going on is offered.
            if (connected) {
                OnboardingSegmentedActionRow(
                    primaryText = stringResource(R.string.coffeecapp_onboarding_continue),
                    primaryLeadingIcon = Icons.Outlined.CheckCircle,
                    onPrimaryClick = onContinue,
                )
            } else {
                OnboardingSegmentedActionRow(
                    primaryText = stringResource(R.string.coffeecapp_onboarding_sign_in),
                    primaryLeadingIcon = Icons.Outlined.Coffee,
                    primaryTestTag = OnboardingTestTags.COFFEECAPP_SIGN_IN,
                    onPrimaryClick = onSignIn,
                    secondaryText = stringResource(R.string.onboarding_maybe_later),
                    onSecondaryClick = onSkip,
                    secondaryTestTag = OnboardingTestTags.COFFEECAPP_SIGN_IN_SKIP,
                )
            }
        },
    )
}

/** The registry's CoffeecApp sign-in form; on success it offers to save the credentials. */
@Composable
internal fun CoffeecAppLoginModalSheet(
    phone: String,
    region: String?,
    password: String,
    connectionState: ServiceConnectionState,
    error: CoffeecAppLoginError?,
    awaitingSave: Boolean,
    controller: ModalSheetController,
    onPhoneChange: (String) -> Unit,
    onRegionChange: (String) -> Unit,
    onPasswordChange: (String) -> Unit,
    onLogin: () -> Unit,
    onSaveHandled: () -> Unit,
    onDismiss: () -> Unit,
) {
    val locked = connectionState == ServiceConnectionState.Loading || awaitingSave
    PredictiveModalBottomSheet(
        onDismiss = onDismiss,
        controller = controller,
        gesturesEnabled = !locked,
        confirmDismiss = { !locked },
    ) {
        SavePasswordPromptEffect(
            awaitingSave = awaitingSave,
            id = phone.trim(),
            password = password,
            onHandled = onSaveHandled,
        )
        CoffeecAppLoginSheetBody(
            phone = phone,
            region = region,
            password = password,
            submitting = locked,
            error = error,
            onPhoneChange = onPhoneChange,
            onRegionChange = onRegionChange,
            onPasswordChange = onPasswordChange,
            onLogin = onLogin,
        )
    }
}

/** The registry sheet's sign-in page, under the same pinned header, so both look the same. */
@Composable
private fun CoffeecAppLoginSheetBody(
    phone: String,
    region: String?,
    password: String,
    submitting: Boolean,
    error: CoffeecAppLoginError?,
    onPhoneChange: (String) -> Unit,
    onRegionChange: (String) -> Unit,
    onPasswordChange: (String) -> Unit,
    onLogin: () -> Unit,
) {
    SheetPage(
        header = SheetHeaderSpec(
            title = stringResource(R.string.coffeecapp_title),
            subtitle = stringResource(R.string.coffeecapp_login_subtitle),
            trailing = { CoffeecAppForgotPasswordHeaderAction(enabled = !submitting) },
        ),
    ) {
        CoffeecAppLoginPage(
            phone = phone,
            region = region,
            password = password,
            submitting = submitting,
            error = error,
            onPhoneChange = onPhoneChange,
            onRegionChange = onRegionChange,
            onPasswordChange = onPasswordChange,
            onLogin = onLogin,
        )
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

@OnboardingPartPreviews
@Composable
private fun CoffeecAppSheetPreview() = OnboardingSheetPreview {
    CoffeecAppLoginSheetBody(
        phone = "333 123 4567",
        region = "IT",
        password = "",
        submitting = false,
        error = null,
        onPhoneChange = {},
        onRegionChange = {},
        onPasswordChange = {},
        onLogin = {},
    )
}

@OnboardingScreenPreviews
@Composable
private fun CoffeecAppStepPreview() {
    OnboardingPreviewTheme {
        CoffeecAppStepPage(
            applySystemBarPadding = false,
            showTourMedia = true,
            connected = false,
            onSignIn = {},
            onContinue = {},
            onSkip = {},
        )
    }
}

/** The add-account flow shows the service icon instead of the tour mockup. */
@OnboardingScreenPreviews
@Composable
private fun CoffeecAppStepAddAccountPreview() {
    OnboardingPreviewTheme {
        CoffeecAppStepPage(
            applySystemBarPadding = false,
            showTourMedia = false,
            connected = false,
            onSignIn = {},
            onContinue = {},
            onSkip = {},
        )
    }
}
