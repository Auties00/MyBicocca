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
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.zIndex
import it.attendance100.mybicocca.ui.component.modal.SheetHeight
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component.CoffeecAppDispenserArt
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component.CoffeecAppFobArt
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.Coffee
import androidx.compose.material.icons.outlined.Nfc
import androidx.compose.material.icons.outlined.Schedule
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialShapes
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.toShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import it.attendance100.mybicocca.core.os.DeviceType
import it.attendance100.mybicocca.core.os.LocalDeviceType
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppResetPasswordChannel
import it.attendance100.mybicocca.domain.model.coffeecapp.CoffeecAppSignUpRequest
import it.attendance100.mybicocca.domain.model.coffeecapp.normalizeCoffeecAppPhone
import it.attendance100.mybicocca.domain.model.phone.DialRegions
import it.attendance100.mybicocca.ui.component.credentials.SavePasswordPromptEffect
import it.attendance100.mybicocca.ui.component.modal.ModalSheetController
import it.attendance100.mybicocca.ui.component.modal.PredictiveModalBottomSheet
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec
import it.attendance100.mybicocca.ui.component.modal.SheetPager
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingTestTags
import it.attendance100.mybicocca.ui.screen.onboarding.ServiceConnectionState
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppLoginError
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component.CoffeecAppForgotPasswordHeaderAction
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component.CoffeecAppForgotPasswordPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component.CoffeecAppLoginPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component.CoffeecAppRecaptchaDialog
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component.CoffeecAppSignUpPage
import kotlinx.coroutines.launch
import java.util.Locale

/**
 * Connects the CoffeecApp account; the sign-in form is the registry's, in [CoffeecAppLoginModalSheet].
 * Once signed in, the flow goes on to the tag emulation setup in [CoffeecAppNfcStepPage].
 */
@Composable
internal fun CoffeecAppStepPage(
    applySystemBarPadding: Boolean,
    connected: Boolean,
    onSignIn: () -> Unit,
    onContinue: () -> Unit,
    onSkip: () -> Unit,
    modifier: Modifier = Modifier,
) {
    OnboardingUnifiedStepLayout(
        applySystemBarPadding = applySystemBarPadding,
        modifier = modifier,
        hero = { CoffeecAppPreviewScene(deviceType = LocalDeviceType.current) },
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
                    secondaryLeadingIcon = Icons.Outlined.Schedule,
                    onSecondaryClick = onSkip,
                    secondaryTestTag = OnboardingTestTags.COFFEECAPP_SIGN_IN_SKIP,
                )
            }
        },
    )
}

private enum class OnboardingCoffeecAppModalPage { Login, SignUp, ForgotPassword }

/** The registry's CoffeecApp sign-in/sign-up/reset form; on success it offers to save the credentials. */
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
    requiresRecaptcha: Boolean = true,
    onSignUp: suspend (CoffeecAppSignUpRequest) -> Result<Unit> = { Result.success(Unit) },
    onResetPassword: suspend (String, CoffeecAppResetPasswordChannel, String) -> Result<Unit> =
        { _, _, _ -> Result.success(Unit) },
    onSaveHandled: () -> Unit,
    onDismiss: () -> Unit,
) {
    val locked = connectionState == ServiceConnectionState.Loading || awaitingSave
    PredictiveModalBottomSheet(
        onDismiss = onDismiss,
        height = SheetHeight.WrapContent,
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
            requiresRecaptcha = requiresRecaptcha,
            onPhoneChange = onPhoneChange,
            onRegionChange = onRegionChange,
            onPasswordChange = onPasswordChange,
            onLogin = onLogin,
            onSignUp = onSignUp,
            onResetPassword = onResetPassword,
        )
    }
}

/** The registry sheet's sign-in, sign-up, and forgot-password pages under one morphing pager. */
@Composable
private fun CoffeecAppLoginSheetBody(
    phone: String,
    region: String?,
    password: String,
    submitting: Boolean,
    error: CoffeecAppLoginError?,
    requiresRecaptcha: Boolean = true,
    onPhoneChange: (String) -> Unit,
    onRegionChange: (String) -> Unit,
    onPasswordChange: (String) -> Unit,
    onLogin: () -> Unit,
    onSignUp: suspend (CoffeecAppSignUpRequest) -> Result<Unit> = { Result.success(Unit) },
    onResetPassword: suspend (String, CoffeecAppResetPasswordChannel, String) -> Result<Unit> =
        { _, _, _ -> Result.success(Unit) },
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var modalPage by rememberSaveable { mutableStateOf(OnboardingCoffeecAppModalPage.Login) }

    var signUpPhone by rememberSaveable { mutableStateOf("") }
    var signUpRegion by rememberSaveable { mutableStateOf(region) }
    var signUpEmail by rememberSaveable { mutableStateOf("") }
    var signUpPassword by rememberSaveable { mutableStateOf("") }
    var signUpConfirm by rememberSaveable { mutableStateOf("") }
    var signUpTerms by rememberSaveable { mutableStateOf(false) }
    var signUpPrivacy by rememberSaveable { mutableStateOf(false) }
    var signUpAge by rememberSaveable { mutableStateOf(false) }
    var signUpBusy by remember { mutableStateOf(false) }
    var signUpError by remember { mutableStateOf<String?>(null) }

    var forgotPhone by rememberSaveable { mutableStateOf("") }
    var forgotRegion by rememberSaveable { mutableStateOf(region) }
    var forgotChannel by rememberSaveable { mutableStateOf(CoffeecAppResetPasswordChannel.Email) }
    var forgotBusy by remember { mutableStateOf(false) }
    var forgotSent by remember { mutableStateOf(false) }
    var forgotError by remember { mutableStateOf<String?>(null) }

    var pendingRecaptchaFor by remember { mutableStateOf<OnboardingCoffeecAppModalPage?>(null) }

    fun executeSignUp(token: String) {
        val dialCode = DialRegions.byIso(signUpRegion)?.dialCode ?: DialRegions.Italy.dialCode
        val normalized = normalizeCoffeecAppPhone(signUpPhone, dialCode)
        if (normalized == null) {
            signUpError = context.getString(R.string.coffeecapp_phone_invalid)
            return
        }
        val locale = if (Locale.getDefault().language.equals("it", ignoreCase = true)) "it" else "en"
        scope.launch {
            signUpBusy = true
            signUpError = null
            val result = onSignUp(
                CoffeecAppSignUpRequest(
                    phone = normalized,
                    email = signUpEmail.trim(),
                    password = signUpPassword,
                    locale = locale,
                    recaptchaToken = token,
                    acceptTerms = signUpTerms,
                    acceptPrivacy = signUpPrivacy,
                    confirmAge16 = signUpAge,
                ),
            )
            signUpBusy = false
            result.onFailure {
                signUpError = it.message ?: context.getString(R.string.coffeecapp_signup_failed)
            }
        }
    }

    fun executeReset(token: String) {
        val dialCode = DialRegions.byIso(forgotRegion)?.dialCode ?: DialRegions.Italy.dialCode
        val normalized = normalizeCoffeecAppPhone(forgotPhone, dialCode)
        if (normalized == null) {
            forgotError = context.getString(R.string.coffeecapp_phone_invalid)
            return
        }
        scope.launch {
            forgotBusy = true
            forgotError = null
            val result = onResetPassword(normalized, forgotChannel, token)
            forgotBusy = false
            result.onSuccess { forgotSent = true }
                .onFailure { forgotError = it.message ?: context.getString(R.string.coffeecapp_forgot_failed) }
        }
    }

    SheetPager(
        page = modalPage,
        depth = { if (it == OnboardingCoffeecAppModalPage.Login) 0 else 1 },
        backTo = if (modalPage == OnboardingCoffeecAppModalPage.Login) null else OnboardingCoffeecAppModalPage.Login,
        onBack = { modalPage = OnboardingCoffeecAppModalPage.Login },
        header = { current ->
            when (current) {
                OnboardingCoffeecAppModalPage.Login -> SheetHeaderSpec(
                    title = stringResource(R.string.coffeecapp_title),
                    subtitle = stringResource(R.string.coffeecapp_login_subtitle),
                    trailing = {
                        CoffeecAppForgotPasswordHeaderAction(
                            enabled = !submitting,
                            onClick = {
                                forgotSent = false
                                forgotError = null
                                modalPage = OnboardingCoffeecAppModalPage.ForgotPassword
                            },
                        )
                    },
                )

                OnboardingCoffeecAppModalPage.SignUp -> SheetHeaderSpec(
                    title = stringResource(R.string.coffeecapp_signup_title),
                    subtitle = stringResource(R.string.coffeecapp_signup_subtitle),
                )

                OnboardingCoffeecAppModalPage.ForgotPassword -> SheetHeaderSpec(
                    title = stringResource(R.string.coffeecapp_forgot_title),
                    subtitle = stringResource(R.string.coffeecapp_forgot_subtitle),
                )
            }
        },
    ) { current ->
        when (current) {
            OnboardingCoffeecAppModalPage.Login -> CoffeecAppLoginPage(
                phone = phone,
                region = region,
                password = password,
                submitting = submitting,
                error = error,
                onPhoneChange = onPhoneChange,
                onRegionChange = onRegionChange,
                onPasswordChange = onPasswordChange,
                onLogin = onLogin,
                onCreateAccount = {
                    signUpError = null
                    modalPage = OnboardingCoffeecAppModalPage.SignUp
                },
            )

            OnboardingCoffeecAppModalPage.SignUp -> CoffeecAppSignUpPage(
                phone = signUpPhone,
                region = signUpRegion,
                email = signUpEmail,
                password = signUpPassword,
                confirmPassword = signUpConfirm,
                acceptTerms = signUpTerms,
                acceptPrivacy = signUpPrivacy,
                confirmAge16 = signUpAge,
                submitting = submitting || signUpBusy,
                errorMessage = signUpError,
                onPhoneChange = { signUpPhone = it; signUpError = null },
                onRegionChange = { signUpRegion = it },
                onEmailChange = { signUpEmail = it; signUpError = null },
                onPasswordChange = { signUpPassword = it; signUpError = null },
                onConfirmPasswordChange = { signUpConfirm = it; signUpError = null },
                onAcceptTermsChange = { signUpTerms = it },
                onAcceptPrivacyChange = { signUpPrivacy = it },
                onConfirmAge16Change = { signUpAge = it },
                onSubmit = {
                    if (requiresRecaptcha) {
                        pendingRecaptchaFor = OnboardingCoffeecAppModalPage.SignUp
                    } else {
                        executeSignUp("")
                    }
                },
            )

            OnboardingCoffeecAppModalPage.ForgotPassword -> CoffeecAppForgotPasswordPage(
                phone = forgotPhone,
                region = forgotRegion,
                channel = forgotChannel,
                submitting = forgotBusy,
                sent = forgotSent,
                errorMessage = forgotError,
                onPhoneChange = { forgotPhone = it; forgotError = null },
                onRegionChange = { forgotRegion = it },
                onChannelChange = { forgotChannel = it },
                onSubmit = {
                    if (requiresRecaptcha) {
                        pendingRecaptchaFor = OnboardingCoffeecAppModalPage.ForgotPassword
                    } else {
                        executeReset("")
                    }
                },
                onBackToLogin = { modalPage = OnboardingCoffeecAppModalPage.Login },
            )
        }
    }

    if (pendingRecaptchaFor != null) {
        CoffeecAppRecaptchaDialog(
            onToken = { token ->
                val target = pendingRecaptchaFor
                pendingRecaptchaFor = null
                when (target) {
                    OnboardingCoffeecAppModalPage.SignUp -> executeSignUp(token)
                    OnboardingCoffeecAppModalPage.ForgotPassword -> executeReset(token)
                    else -> Unit
                }
            },
            onDismiss = { pendingRecaptchaFor = null },
        )
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun CoffeecAppPreviewScene(
    modifier: Modifier = Modifier,
    deviceType: DeviceType = LocalDeviceType.current,
) {
    val scheme = MaterialTheme.colorScheme
    val inspection = LocalInspectionMode.current
    val motion = rememberOnboardingFloatMotion()
    val wavePhase = if (inspection) {
        0.45f
    } else {
        rememberInfiniteTransition(label = "coffeecapp_nfc_waves").animateFloat(
            initialValue = 0f,
            targetValue = 1f,
            animationSpec = infiniteRepeatable(
                animation = tween(durationMillis = 1_800, easing = LinearEasing),
                repeatMode = RepeatMode.Restart,
            ),
            label = "coffeecapp_wave_phase",
        ).value
    }

    BoxWithConstraints(
        modifier = modifier
            .fillMaxSize()
            .padding(horizontal = 4.dp, vertical = 4.dp),
        contentAlignment = Alignment.Center,
    ) {
        val wide = deviceType != DeviceType.Phone || maxWidth >= 420.dp
        val dispenserHeight = if (wide) 316.dp else 284.dp
        val fobHeight = if (wide) 162.dp else 142.dp

        // Warm expressive backdrop behind the dispenser + fob.
        Box(
            modifier = Modifier
                .size(if (wide) 296.dp else 258.dp)
                .onboardingFloatLayer(motion, depth = -0.45f, spinDirection = -1f, driftDp = 3f, perspectiveTiltDegrees = 3f)
                .clip(MaterialShapes.Sunny.toShape())
                .background(scheme.primaryContainer.copy(alpha = 0.24f)),
        )

        Box(
            modifier = Modifier.size(if (wide) 372.dp else 334.dp),
            contentAlignment = Alignment.Center,
        ) {
            // Vending/water dispenser on the left.
            CoffeecAppDispenserArt(
                modifier = Modifier
                    .align(Alignment.CenterStart)
                    .offset(x = 8.dp, y = 4.dp)
                    .height(dispenserHeight)
                    .zIndex(1f)
                    .onboardingFloatLayer(motion, depth = 0.7f, baseRotationZ = -2f, phaseOffset = 0.4f, driftDp = 3.5f),
            )

            // Pulsing NFC arcs originating right beside the fob and radiating up-left toward the reader.
            Canvas(
                modifier = Modifier
                    .align(Alignment.Center)
                    .offset(x = 38.dp, y = 8.dp)
                    .size(92.dp)
                    .zIndex(2f)
                    .onboardingFloatLayer(motion, depth = 1.0f, phaseOffset = 1.6f, driftDp = 3f, perspectiveTiltDegrees = 4f),
            ) {
                val stroke = Stroke(width = 3.2.dp.toPx(), cap = StrokeCap.Round)
                repeat(3) { index ->
                    val phase = (wavePhase + index / 3f) % 1f
                    val radius = size.minDimension * (0.16f + 0.44f * phase)
                    val alpha = (1f - phase).coerceIn(0f, 1f) * 0.75f
                    drawArc(
                        color = scheme.primary.copy(alpha = alpha),
                        startAngle = 166f,
                        sweepAngle = 70f,
                        useCenter = false,
                        topLeft = Offset(size.width * 0.86f - radius, size.height * 0.74f - radius),
                        size = Size(radius * 2f, radius * 2f),
                        style = stroke,
                    )
                }
            }

            // NFC key fob floating in front on the right, angled toward the dispenser reader.
            CoffeecAppFobArt(
                modifier = Modifier
                    .align(Alignment.CenterEnd)
                    .offset(x = (-6).dp, y = 32.dp)
                    .height(fobHeight)
                    .zIndex(3f)
                    .onboardingFloatLayer(motion, depth = 1.3f, baseRotationZ = 8f, phaseOffset = 2.8f, driftDp = 5.5f, perspectiveTiltDegrees = 9f),
            )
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
            connected = false,
            onSignIn = {},
            onContinue = {},
            onSkip = {},
        )
    }
}
