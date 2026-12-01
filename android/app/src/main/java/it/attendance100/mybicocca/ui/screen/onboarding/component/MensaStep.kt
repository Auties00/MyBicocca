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
import it.attendance100.mybicocca.ui.component.modal.ModalSheetController
import it.attendance100.mybicocca.ui.component.modal.PredictiveModalBottomSheet
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingError
import it.attendance100.mybicocca.ui.screen.onboarding.ServiceConnectionState
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component.MensaFoodCatalogPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component.MensaForgotPasswordHeaderAction
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component.MensaLoginPage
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

@Composable
internal fun MensaPreviewScene(
    modifier: Modifier = Modifier,
    deviceType: DeviceType = LocalDeviceType.current,
) {
    val scrollState = rememberScrollState()
    var favouriteIds by remember { mutableStateOf(setOf(MensaPreviewData.containsDish.id)) }

    LaunchedEffect(Unit) {
        while (true) {
            delay(1600L)
            if (scrollState.maxValue > 0) {
                scrollState.animateScrollTo(
                    value = (scrollState.maxValue * 0.55f).toInt(),
                    animationSpec = tween(durationMillis = 1500, easing = FastOutSlowInEasing),
                )
            }
            delay(800L)
            favouriteIds = setOf(MensaPreviewData.containsDish.id, MensaPreviewData.plainDish.id)
            delay(1400L)
            scrollState.animateScrollTo(
                value = 0,
                animationSpec = tween(durationMillis = 1300, easing = FastOutSlowInEasing),
            )
            favouriteIds = setOf(MensaPreviewData.containsDish.id)
        }
    }

    OnboardingDeviceFrame(deviceType = deviceType, modifier = modifier) {
        VirtualDeviceViewport(deviceType = deviceType) {
            PreviewSubPageShell(
                title = stringResource(R.string.mensa_catalog_title),
            ) {
                Spacer(Modifier.height(8.dp))
                MensaFoodCatalogPage(
                    catalog = Loadable.Loaded(MensaPreviewData.dishes),
                    status = SyncStatus.Idle,
                    eligibility = MensaPreviewData.eligibility,
                    allergenPreferences = MensaPreviewData.glutenSelected,
                    onOpenDishes = { _, _ -> },
                    onRetry = {},
                    scrollState = scrollState,
                    favouriteIds = favouriteIds,
                    onToggleFavourite = {},
                    modifier = Modifier.fillMaxSize(),
                )
            }
        }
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

/**
 * Shown after signing in with the temporary password a reset e-mailed: it is meant to be replaced,
 * so the sheet asks for a new one, or lets the user keep it for now.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun MensaNewPasswordPage(
    changing: Boolean,
    failed: Boolean,
    onChange: (String) -> Unit,
    onKeep: () -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    var newPassword by rememberSaveable { mutableStateOf("") }
    var repeatPassword by rememberSaveable { mutableStateOf("") }
    val mismatch = repeatPassword.isNotEmpty() && newPassword != repeatPassword
    val canChange = !changing && newPassword.isNotBlank() && newPassword == repeatPassword

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .navigationBarsPadding()
            .imePadding()
            .padding(start = 24.dp, end = 24.dp, top = 4.dp, bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(
            text = stringResource(R.string.mensa_temporary_password_title),
            style = MaterialTheme.typography.titleLargeEmphasized,
            fontWeight = FontWeight.Bold,
            color = scheme.onSurface,
        )
        Text(
            text = stringResource(R.string.mensa_temporary_password_body),
            style = MaterialTheme.typography.bodyMedium,
            color = scheme.onSurfaceVariant,
        )
        PasswordTextField(
            value = newPassword,
            onValueChange = { newPassword = it },
            enabled = !changing,
            labelRes = R.string.mensa_account_new_password,
            imeAction = ImeAction.Next,
            modifier = Modifier
                .fillMaxWidth()
                .semantics { contentType = ContentType.NewPassword },
        )
        PasswordTextField(
            value = repeatPassword,
            onValueChange = { repeatPassword = it },
            enabled = !changing,
            labelRes = R.string.mensa_account_repeat_password,
            isError = mismatch || failed,
            errorText = when {
                mismatch -> stringResource(R.string.mensa_account_password_mismatch)
                failed -> stringResource(R.string.mensa_temporary_password_failed)
                else -> null
            },
            imeAction = ImeAction.Done,
            onImeAction = { if (canChange) onChange(newPassword) },
            modifier = Modifier
                .fillMaxWidth()
                .semantics { contentType = ContentType.NewPassword },
        )
        Spacer(Modifier.height(4.dp))
        OnboardingSegmentedActionRow(
            primaryText = stringResource(R.string.mensa_temporary_password_change),
            primaryEnabled = canChange,
            primaryLoading = changing,
            onPrimaryClick = { onChange(newPassword) },
            secondaryText = stringResource(R.string.mensa_temporary_password_keep),
            onSecondaryClick = onKeep,
        )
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

@OnboardingPartPreviews
@Composable
private fun MensaNewPasswordPagePreview() = OnboardingSheetPreview {
    MensaNewPasswordPage(changing = false, failed = false, onChange = {}, onKeep = {})
}
