package it.attendance100.mybicocca.ui.screen.onboarding.component

import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.os.DeviceType
import it.attendance100.mybicocca.core.os.LocalDeviceType
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.core.state.SyncStatus
import it.attendance100.mybicocca.domain.model.mensa.asMensaLoginEmail
import it.attendance100.mybicocca.ui.component.credentials.SavePasswordPromptEffect
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Surface
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.zIndex
import kotlin.math.abs
import it.attendance100.mybicocca.ui.component.modal.ModalSheetController
import it.attendance100.mybicocca.ui.component.modal.PredictiveModalBottomSheet
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingError
import it.attendance100.mybicocca.ui.screen.onboarding.ServiceConnectionState
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component.MensaFoodCatalogPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component.MensaForgotPasswordHeaderAction
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component.MensaLoginPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component.MensaNewPasswordPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component.MensaPasswordResetRoute
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component.MensaPreviewData
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component.MensaSignUpRoute
import kotlinx.coroutines.delay
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingTestTags
import androidx.compose.material3.MaterialShapes
import androidx.compose.material3.toShape
import androidx.compose.material.icons.outlined.Restaurant
import androidx.compose.material.icons.outlined.Restaurant
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.semantics.contentType
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import it.attendance100.mybicocca.ui.component.input.PasswordTextField

/**
 * Connects the Fresh & Natural canteen account; sign-in and sign-up happen in [MensaLoginModalSheet]. The first launch shows the tour mockup; adding an account shows just the service icon.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun MensaStepPage(
    applySystemBarPadding: Boolean,
    showTourMedia: Boolean,
    onSignIn: () -> Unit,
    onSkip: () -> Unit,
    modifier: Modifier = Modifier,
) {
    OnboardingUnifiedStepLayout(
        applySystemBarPadding = applySystemBarPadding,
        modifier = modifier,
        hero = {
            if (showTourMedia) {
                MensaPreviewScene(deviceType = LocalDeviceType.current)
            } else {
                ServiceIconHero(icon = Icons.Outlined.Restaurant, shape = MaterialShapes.Sunny.toShape())
            }
        },
        copy = { MensaStepCopy() },
        bottomActions = {
            OnboardingSegmentedActionRow(
                primaryText = stringResource(R.string.onboarding_mensa_open_cta),
                primaryLeadingIcon = Icons.Outlined.Restaurant,
                primaryTestTag = OnboardingTestTags.MENSA_OPEN_MODAL,
                onPrimaryClick = onSignIn,
                secondaryText = stringResource(R.string.onboarding_maybe_later),
                onSecondaryClick = onSkip,
                secondaryTestTag = OnboardingTestTags.MENSA_SKIP,
            )
        },
    )
}

@Composable
internal fun MensaStepCopy(
    modifier: Modifier = Modifier,
) {
    CenteredServiceStepCopy(
        title = stringResource(R.string.onboarding_mensa_title),
        body = stringResource(R.string.onboarding_mensa_body),
        modifier = modifier,
    )
}

private const val MENSA_MENU_CARD_ASPECT = 195f / 312.7f

// One menu card per distinct colour: navy, green, crimson (center), purple, orange.
private val AllMensaMenuDrawables = listOf(
    R.drawable.mensa_menu_card_u12bar,
    R.drawable.mensa_menu_card_u6gf,
    R.drawable.mensa_menu_card_u6,
    R.drawable.mensa_menu_card_u6bar,
    R.drawable.mensa_menu_card_u3bar,
)

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun MensaPreviewScene(
    modifier: Modifier = Modifier,
    deviceType: DeviceType = LocalDeviceType.current,
) {
    val scheme = MaterialTheme.colorScheme
    val motion = rememberOnboardingFloatMotion()

    BoxWithConstraints(
        modifier = modifier
            .fillMaxSize()
            .padding(horizontal = 4.dp, vertical = 4.dp),
        contentAlignment = Alignment.Center,
    ) {
        val wide = deviceType != DeviceType.Phone || maxWidth >= 420.dp
        val contentMaxW = if (wide) 390.dp else 348.dp
        val cardHeight = if (wide) 132.dp else 116.dp

        // Warm expressive backdrop shape drifting opposite foreground.
        Box(
            modifier = Modifier
                .size(if (wide) 264.dp else 224.dp)
                .onboardingFloatLayer(motion, depth = -0.45f, spinDirection = -1f, driftDp = 3f, perspectiveTiltDegrees = 3f)
                .clip(MaterialShapes.Sunny.toShape())
                .background(scheme.primaryContainer.copy(alpha = 0.24f)),
        )

        Column(
            modifier = Modifier
                .widthIn(max = contentMaxW)
                .fillMaxWidth(),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            // Top fan: 5 distinct-colour portrait menu cards (195 × 312.7) with clean separation above the tray.
            val centerIdx = (AllMensaMenuDrawables.size - 1) / 2f
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(cardHeight + 22.dp),
                contentAlignment = Alignment.TopCenter,
            ) {
                AllMensaMenuDrawables.forEachIndexed { index, drawableRes ->
                    val rel = index - centerIdx // -2..+2
                    val absRel = abs(rel)
                    val xStep = if (wide) 46.dp else 40.dp
                    val arcDip = (absRel * absRel * (if (wide) 4.5f else 4f)).dp
                    val zOrder = 3f - absRel

                    MensaMenuArtCard(
                        drawableRes = drawableRes,
                        modifier = Modifier
                            .height(cardHeight)
                            .offset(x = xStep * rel, y = arcDip)
                            .zIndex(zOrder)
                            .onboardingFloatLayer(
                                motion = motion,
                                depth = 0.65f + (2f - absRel) * 0.12f,
                                baseRotationZ = rel * 9f,
                                phaseOffset = index * 1.1f,
                                driftDp = 3.5f,
                            ),
                    )
                }
            }

            Spacer(Modifier.height(12.dp))

            // Middle: Terracotta canteen tray with dishes, bread, apple, coke, and cutlery.
            OnboardingMensaTray(
                modifier = Modifier
                    .zIndex(10f)
                    .width(if (wide) 292.dp else 264.dp)
                    .height(if (wide) 148.dp else 134.dp)
                    .onboardingFloatLayer(
                        motion = motion,
                        depth = 1.1f,
                        baseRotationZ = -2.5f,
                        phaseOffset = 1.6f,
                        driftDp = 4f,
                        perspectiveTiltDegrees = 8f,
                    ),
            )

            Spacer(Modifier.height(10.dp))

            // Bottom: Takeaway bag cleanly spaced below the tray without clipping.
            Image(
                painter = painterResource(R.drawable.mensa_art_takeaway_bag),
                contentDescription = null,
                contentScale = ContentScale.Fit,
                modifier = Modifier
                    .size(if (wide) 118.dp else 104.dp)
                    .zIndex(12f)
                    .onboardingFloatLayer(
                        motion = motion,
                        depth = 1.25f,
                        baseRotationZ = 5f,
                        phaseOffset = 3.6f,
                        driftDp = 4.5f,
                        perspectiveTiltDegrees = 9f,
                    ),
            )
        }
    }
}

@Composable
private fun MensaMenuArtCard(
    @androidx.annotation.DrawableRes drawableRes: Int,
    modifier: Modifier = Modifier,
) {
    Image(
        painter = painterResource(drawableRes),
        contentDescription = null,
        contentScale = ContentScale.Fit,
        modifier = modifier
            .aspectRatio(MENSA_MENU_CARD_ASPECT)
            .shadow(6.dp, RoundedCornerShape(12.dp), clip = false)
            .clip(RoundedCornerShape(12.dp)),
    )
}

@Composable
private fun OnboardingMensaTray(modifier: Modifier = Modifier) {
    val trayRim = Color(0xFFA35143)
    val trayWell = Color(0xFF7A3634)
    val trayEdge = Color(0xFFB8634F)
    val trayBevel = Color(0xFF8E4640)

    Box(
        modifier = modifier.shadow(10.dp, RoundedCornerShape(22.dp), clip = false),
        contentAlignment = Alignment.Center,
    ) {
        Canvas(modifier = Modifier.fillMaxSize()) {
            val handleW = 10.dp.toPx()
            val bodyLeft = handleW
            val bodyW = size.width - handleW * 2f
            val corner = 18.dp.toPx()
            val inset = 9.dp.toPx()

            // Side handles.
            drawRoundRect(
                color = trayRim,
                topLeft = Offset(0f, size.height * 0.28f),
                size = Size(handleW + 6.dp.toPx(), size.height * 0.44f),
                cornerRadius = CornerRadius(6.dp.toPx()),
            )
            drawRoundRect(
                color = trayRim,
                topLeft = Offset(size.width - handleW - 6.dp.toPx(), size.height * 0.28f),
                size = Size(handleW + 6.dp.toPx(), size.height * 0.44f),
                cornerRadius = CornerRadius(6.dp.toPx()),
            )

            // Outer rim.
            drawRoundRect(
                color = trayRim,
                topLeft = Offset(bodyLeft, 0f),
                size = Size(bodyW, size.height),
                cornerRadius = CornerRadius(corner),
            )
            // Inner bevel highlight.
            drawRoundRect(
                color = trayEdge,
                topLeft = Offset(bodyLeft + 1.5.dp.toPx(), 1.5.dp.toPx()),
                size = Size(bodyW - 3.dp.toPx(), size.height - 3.dp.toPx()),
                cornerRadius = CornerRadius(corner - 1.dp.toPx()),
                style = Stroke(width = 2.dp.toPx()),
            )
            // Inner well.
            drawRoundRect(
                color = trayWell,
                topLeft = Offset(bodyLeft + inset, inset),
                size = Size(bodyW - inset * 2f, size.height - inset * 2f),
                cornerRadius = CornerRadius(corner - 6.dp.toPx()),
            )
            drawRoundRect(
                color = trayBevel,
                topLeft = Offset(bodyLeft + inset, inset),
                size = Size(bodyW - inset * 2f, size.height - inset * 2f),
                cornerRadius = CornerRadius(corner - 6.dp.toPx()),
                style = Stroke(width = 1.5.dp.toPx()),
            )
        }

        // Cutlery on the left side of the tray.
        Image(
            painter = painterResource(R.drawable.mensa_art_tray_cutlery),
            contentDescription = null,
            modifier = Modifier
                .align(Alignment.CenterStart)
                .offset(x = 20.dp, y = 2.dp)
                .size(width = 30.dp, height = 74.dp),
        )

        // Bread roll neatly above the pasta plate without clipping it.
        Image(
            painter = painterResource(R.drawable.mensa_art_tray_bread),
            contentDescription = null,
            modifier = Modifier
                .align(Alignment.TopStart)
                .offset(x = 64.dp, y = 13.dp)
                .size(32.dp),
        )

        // Primo plate (bottom-left of center).
        Image(
            painter = painterResource(R.drawable.mensa_art_pasta_tomato),
            contentDescription = null,
            modifier = Modifier
                .align(Alignment.BottomStart)
                .offset(x = 54.dp, y = (-14).dp)
                .size(76.dp),
        )

        // Secondo / salad plate (top-right of center).
        Image(
            painter = painterResource(R.drawable.mensa_art_salad),
            contentDescription = null,
            modifier = Modifier
                .align(Alignment.TopCenter)
                .offset(x = 24.dp, y = 14.dp)
                .size(64.dp),
        )

        // Apple (bottom-right of center, below salad).
        Image(
            painter = painterResource(R.drawable.mensa_art_tray_apple),
            contentDescription = null,
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .offset(x = 24.dp, y = (-15).dp)
                .size(38.dp),
        )

        // Coke on the right side of the tray.
        Image(
            painter = painterResource(R.drawable.mensa_art_drink_cola_still),
            contentDescription = null,
            modifier = Modifier
                .align(Alignment.CenterEnd)
                .offset(x = (-22).dp, y = 0.dp)
                .size(44.dp),
        )
    }
}

// Each step's hero on its own, at the size the phone layout gives it.

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun MensaLoginModalSheet(
    initialEmail: String,
    connectionState: ServiceConnectionState,
    error: OnboardingError?,
    controller: ModalSheetController,
    onLogin: (email: String, password: String, alreadySaved: Boolean) -> Unit,
    onDismissError: () -> Unit,
    onDismiss: () -> Unit,
    password: String = "",
    awaitingSave: Boolean = false,
    onSaveHandled: () -> Unit = {},
    temporaryPassword: Boolean = false,
    passwordChanging: Boolean = false,
    passwordChangeFailed: Boolean = false,
    onChangePassword: (String) -> Unit = {},
    onKeepTemporaryPassword: () -> Unit = {},
) {
    val loading = connectionState == ServiceConnectionState.Loading || awaitingSave || passwordChanging
    // The new-password page is left through its buttons: the save step only runs in this sheet.
    val locked = loading || temporaryPassword

    PredictiveModalBottomSheet(
        onDismiss = onDismiss,
        controller = controller,
        gesturesEnabled = !locked,
        confirmDismiss = { !locked },
    ) {
        SavePasswordPromptEffect(
            awaitingSave = awaitingSave,
            id = initialEmail.asMensaLoginEmail(),
            password = password,
            onHandled = onSaveHandled,
        )

        if (temporaryPassword) {
            MensaNewPasswordPage(
                changing = passwordChanging,
                failed = passwordChangeFailed,
                onChange = onChangePassword,
                onKeep = onKeepTemporaryPassword,
            )
        } else {
            FormOrError(
                error = error,
                onDismissError = onDismissError,
                onRetry = onDismissError,
            ) {
                MensaLoginSheetBody(initialEmail = initialEmail, loading = loading, onLogin = onLogin)
            }
        }
    }
}

private enum class MensaSheetMode { Login, SignUp, PasswordReset }

/** The Fresh & Natural sheet's login page, which can switch to sign-up or password reset. */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun MensaLoginSheetBody(
    initialEmail: String,
    loading: Boolean,
    onLogin: (email: String, password: String, alreadySaved: Boolean) -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    var mode by rememberSaveable { mutableStateOf(MensaSheetMode.Login) }
    var prefillEmail by rememberSaveable(initialEmail) { mutableStateOf(initialEmail) }
    var typedLoginEmail by rememberSaveable(initialEmail) { mutableStateOf(initialEmail) }
    var highlightForgotPasswordKey by rememberSaveable { mutableIntStateOf(0) }
    val inSubMode = mode != MensaSheetMode.Login

    BackHandler(enabled = inSubMode && !loading) {
        mode = MensaSheetMode.Login
    }

    Box(
        modifier = Modifier
            .fillMaxWidth()
            .navigationBarsPadding()
            .imePadding(),
    ) {
        Column(modifier = Modifier.fillMaxWidth()) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(
                        start = if (inSubMode) 10.dp else 24.dp,
                        end = if (inSubMode) 24.dp else 12.dp,
                        top = 4.dp,
                        bottom = 12.dp,
                    ),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                if (inSubMode) {
                    IconButton(
                        onClick = {
                            haptic.tap()
                            mode = MensaSheetMode.Login
                        },
                        enabled = !loading,
                    ) {
                        Icon(
                            imageVector = Icons.AutoMirrored.Outlined.ArrowBack,
                            contentDescription = stringResource(R.string.onboarding_back),
                            tint = scheme.onSurface,
                        )
                    }
                }
                Column(
                    modifier = Modifier.weight(1f),
                    horizontalAlignment = Alignment.Start,
                ) {
                    Text(
                        text = when (mode) {
                            MensaSheetMode.Login -> stringResource(R.string.mensa_login_title)
                            MensaSheetMode.SignUp -> stringResource(R.string.mensa_login_new_account)
                            MensaSheetMode.PasswordReset -> stringResource(R.string.mensa_reset_title)
                        },
                        style = MaterialTheme.typography.titleLargeEmphasized,
                        fontWeight = FontWeight.Bold,
                        color = scheme.onSurface,
                    )
                    Text(
                        text = stringResource(R.string.mensa_register_subtitle),
                        style = MaterialTheme.typography.bodySmall,
                        color = scheme.onSurfaceVariant,
                    )
                }
                if (!inSubMode) {
                    MensaForgotPasswordHeaderAction(
                        enabled = !loading,
                        emphasizeKey = highlightForgotPasswordKey,
                        onClick = {
                            if (typedLoginEmail.isNotBlank()) prefillEmail = typedLoginEmail.trim()
                            mode = MensaSheetMode.PasswordReset
                        },
                    )
                }
            }

            AnimatedContent(
                targetState = mode,
                transitionSpec = { fadeIn(tween(220)) togetherWith fadeOut(tween(160)) },
                label = "mensa_modal_mode",
            ) { currentMode ->
                when (currentMode) {
                    MensaSheetMode.SignUp -> {
                        MensaSignUpRoute(
                            initialEmail = prefillEmail,
                            onActivated = { account ->
                                if (account != null) {
                                    prefillEmail = account.email
                                    mode = MensaSheetMode.Login
                                    // A new account is never in the password manager yet.
                                    onLogin(account.email, account.password, false)
                                } else {
                                    mode = MensaSheetMode.Login
                                }
                            },
                            onLogInInstead = { email ->
                                if (email.isNotBlank()) {
                                    prefillEmail = email
                                    typedLoginEmail = email
                                }
                                highlightForgotPasswordKey++
                                mode = MensaSheetMode.Login
                            },
                        )
                    }
                    MensaSheetMode.PasswordReset -> {
                        MensaPasswordResetRoute(
                            initialEmail = prefillEmail,
                            onBackToLogin = { email ->
                                if (email.isNotBlank()) {
                                    prefillEmail = email
                                    typedLoginEmail = email
                                }
                                mode = MensaSheetMode.Login
                            },
                        )
                    }
                    MensaSheetMode.Login -> {
                        MensaLoginPage(
                            submitting = loading,
                            onLogin = onLogin,
                            onCreateAccount = { mode = MensaSheetMode.SignUp },
                            initialEmail = prefillEmail,
                            onEmailChange = { typedLoginEmail = it },
                        )
                    }
                }
            }
        }
    }
}

@OnboardingPartPreviews
@Composable
private fun MensaSheetPreview() = OnboardingSheetPreview {
    MensaLoginSheetBody(initialEmail = "m.rossi@campus.unimib.it", loading = false, onLogin = { _, _, _ -> })
}

@OnboardingScreenPreviews
@Composable
private fun MensaStepPagePreview() {
    OnboardingPreviewTheme {
        MensaStepPage(applySystemBarPadding = false, showTourMedia = true, onSignIn = {}, onSkip = {})
    }
}

/** The add-account flow shows the service icon instead of the tour mockup. */
@OnboardingScreenPreviews
@Composable
private fun MensaStepPageAddAccountPreview() {
    OnboardingPreviewTheme {
        MensaStepPage(applySystemBarPadding = false, showTourMedia = false, onSignIn = {}, onSkip = {})
    }
}
