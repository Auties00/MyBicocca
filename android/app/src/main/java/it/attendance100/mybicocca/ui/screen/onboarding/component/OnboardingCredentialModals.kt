package it.attendance100.mybicocca.ui.screen.onboarding.component

import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.tween
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.AlternateEmail
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.School
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialShapes
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.toShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.snapshotFlow
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalAutofillManager
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentType
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.domain.model.account.SignInFailure
import it.attendance100.mybicocca.ui.component.input.PasswordTextField
import it.attendance100.mybicocca.ui.component.modal.ModalSheetController
import it.attendance100.mybicocca.ui.component.modal.PredictiveModalBottomSheet
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingError
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingTestTags
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingUiState
import it.attendance100.mybicocca.ui.screen.onboarding.ServiceConnectionState
import it.attendance100.mybicocca.ui.screen.registry.subscreen.library.component.LoginPage as LibraryLoginPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.library.state.LibraryLoginFeedback
import it.attendance100.mybicocca.ui.screen.registry.subscreen.library.state.LibraryLoginPhase
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component.MensaLoginPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component.MensaSignUpRoute
import it.attendance100.mybicocca.ui.theme.LocalIsOnline
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.withTimeoutOrNull

private val ModalFieldShape = RoundedCornerShape(16.dp)

// How long to wait for a save-password prompt to take focus before assuming none will show.
private const val SAVE_PROMPT_APPEAR_MS = 900L

// Upper bound on how long the sheet waits for an open save-password prompt to close.
private const val SAVE_PROMPT_MAX_MS = 60_000L

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun Esse3LoginModalSheet(
    emailInput: String,
    emailError: Boolean,
    esse3Error: SignInFailure?,
    credentialsRejected: Boolean,
    password: String,
    connectionState: ServiceConnectionState,
    awaitingSave: Boolean,
    error: OnboardingError?,
    controller: ModalSheetController,
    onEmailChange: (String) -> Unit,
    onPasswordChange: (String) -> Unit,
    onConnect: () -> Unit,
    onSaveHandled: () -> Unit,
    onDismissError: () -> Unit,
    onRetry: () -> Unit,
    onDismiss: () -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    val keyboard = LocalSoftwareKeyboardController.current
    val isOnline = LocalIsOnline.current
    val loading = connectionState == ServiceConnectionState.Loading || awaitingSave
    val showDefaultSuffix = '@' !in emailInput
    val canSubmit = isOnline && emailInput.isNotBlank() && password.isNotBlank()

    PredictiveModalBottomSheet(
        onDismiss = onDismiss,
        controller = controller,
        gesturesEnabled = !loading,
        confirmDismiss = { !loading },
    ) {
        SavePasswordPromptEffect(awaitingSave = awaitingSave, onHandled = onSaveHandled)

        FormOrError(
            error = error,
            onDismissError = onDismissError,
            onRetry = onRetry,
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .navigationBarsPadding()
                    .imePadding()
                    .padding(start = 24.dp, end = 24.dp, top = 4.dp, bottom = 24.dp),
                verticalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                CredentialModalHeader(
                    icon = Icons.Outlined.School,
                    iconShape = MaterialShapes.Cookie9Sided.toShape(),
                    title = stringResource(R.string.onboarding_esse3_modal_title),
                    subtitle = stringResource(R.string.onboarding_esse3_modal_subtitle),
                )

                OutlinedTextField(
                    value = emailInput,
                    onValueChange = onEmailChange,
                    enabled = !loading,
                    singleLine = true,
                    isError = emailError || credentialsRejected,
                    shape = ModalFieldShape,
                    label = { Text(stringResource(R.string.onboarding_esse3_email_label)) },
                    placeholder = { Text(stringResource(R.string.onboarding_esse3_email_placeholder)) },
                    leadingIcon = { Icon(Icons.Outlined.AlternateEmail, contentDescription = null) },
                    suffix = if (showDefaultSuffix) {
                        {
                            Text(
                                text = "@${OnboardingUiState.CAMPUS_DOMAIN}",
                                color = scheme.onSurfaceVariant,
                            )
                        }
                    } else {
                        null
                    },
                    supportingText = if (emailError) {
                        { Text(stringResource(R.string.onboarding_esse3_email_error)) }
                    } else {
                        null
                    },
                    keyboardOptions = KeyboardOptions(
                        keyboardType = KeyboardType.Email,
                        imeAction = ImeAction.Next,
                    ),
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag(OnboardingTestTags.ESSE3_EMAIL)
                        .semantics { contentType = ContentType.Username + ContentType.EmailAddress },
                )

                PasswordTextField(
                    value = password,
                    onValueChange = onPasswordChange,
                    enabled = !loading,
                    isError = credentialsRejected,
                    shape = ModalFieldShape,
                    labelRes = R.string.onboarding_esse3_password_label,
                    leadingIcon = { Icon(Icons.Outlined.Lock, contentDescription = null) },
                    imeAction = ImeAction.Done,
                    onImeAction = {
                        if (canSubmit) {
                            keyboard?.hide()
                            onConnect()
                        }
                    },
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag(OnboardingTestTags.ESSE3_PASSWORD),
                )

                AnimatedVisibility(
                    visible = esse3Error != null,
                    enter = expandVertically() + fadeIn(),
                    exit = shrinkVertically() + fadeOut(),
                ) {
                    val messageRes = esse3Error?.toEsse3StringRes() ?: R.string.auth_error_unknown
                    Surface(
                        shape = RoundedCornerShape(16.dp),
                        color = scheme.errorContainer,
                        contentColor = scheme.onErrorContainer,
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 14.dp, vertical = 12.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            Icon(
                                imageVector = Icons.Outlined.ErrorOutline,
                                contentDescription = null,
                                tint = scheme.error,
                                modifier = Modifier.size(20.dp),
                            )
                            Text(
                                text = stringResource(messageRes),
                                style = MaterialTheme.typography.bodySmall,
                                fontWeight = FontWeight.Medium,
                                color = scheme.onErrorContainer,
                            )
                        }
                    }
                }

                Spacer(Modifier.height(4.dp))

                OnboardingPrimaryButton(
                    text = stringResource(R.string.onboarding_esse3_cta),
                    enabled = canSubmit,
                    loading = loading,
                    onClick = {
                        keyboard?.hide()
                        onConnect()
                    },
                    modifier = Modifier.testTag(OnboardingTestTags.ESSE3_CONNECT),
                )
            }
        }
    }
}

/**
 * Asks the password manager to save the verified credentials while the fields still hold them,
 * then holds the sheet until its save prompt closes. The prompt is a separate window, so this
 * window losing focus shortly after the commit means it is showing.
 */
@Composable
private fun SavePasswordPromptEffect(awaitingSave: Boolean, onHandled: () -> Unit) {
    val autofillManager = LocalAutofillManager.current
    val windowInfo = LocalWindowInfo.current
    val latestOnHandled by rememberUpdatedState(onHandled)
    LaunchedEffect(awaitingSave) {
        if (!awaitingSave) return@LaunchedEffect
        autofillManager?.commit()
        val focus = snapshotFlow { windowInfo.isWindowFocused }
        val promptShown = withTimeoutOrNull(SAVE_PROMPT_APPEAR_MS) { focus.first { !it } } != null
        if (promptShown) {
            withTimeoutOrNull(SAVE_PROMPT_MAX_MS) { focus.first { it } }
        }
        latestOnHandled()
    }
}

@Composable
internal fun AffluencesLoginModalSheet(
    email: String,
    phase: LibraryLoginPhase,
    feedback: LibraryLoginFeedback?,
    error: OnboardingError?,
    controller: ModalSheetController,
    onSendVerification: () -> Unit,
    onVerifyLink: () -> Unit,
    onDismissFeedback: () -> Unit,
    onResume: () -> Unit,
    onDismissError: () -> Unit,
    onRetry: () -> Unit,
    onSkip: () -> Unit,
    onDismiss: () -> Unit,
) {
    val locked = phase == LibraryLoginPhase.Sending ||
        phase == LibraryLoginPhase.Verifying ||
        feedback == LibraryLoginFeedback.LoggedIn

    PredictiveModalBottomSheet(
        onDismiss = onDismiss,
        controller = controller,
        gesturesEnabled = !locked,
        confirmDismiss = { !locked },
    ) {
        FormOrError(
            error = error,
            onDismissError = onDismissError,
            onRetry = onRetry,
            onSkip = onSkip,
        ) {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .navigationBarsPadding()
                    .imePadding(),
            ) {
                LibraryLoginPage(
                    email = email,
                    phase = phase,
                    feedback = feedback,
                    onSendEmail = onSendVerification,
                    onResendEmail = onSendVerification,
                    onVerify = onVerifyLink,
                    onFeedbackDismiss = onDismissFeedback,
                    onResume = onResume,
                )
            }
        }
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun MensaLoginModalSheet(
    initialEmail: String,
    connectionState: ServiceConnectionState,
    error: OnboardingError?,
    controller: ModalSheetController,
    onLogin: (email: String, password: String) -> Unit,
    onDismissError: () -> Unit,
    onDismiss: () -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    val loading = connectionState == ServiceConnectionState.Loading
    var showSignUp by rememberSaveable { mutableStateOf(false) }
    var prefillEmail by rememberSaveable(initialEmail) { mutableStateOf(initialEmail) }

    PredictiveModalBottomSheet(
        onDismiss = onDismiss,
        controller = controller,
        gesturesEnabled = !loading,
        confirmDismiss = { !loading },
    ) {
        BackHandler(enabled = showSignUp && !loading) {
            showSignUp = false
        }

        FormOrError(
            error = error,
            onDismissError = onDismissError,
            onRetry = onDismissError,
        ) {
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
                                start = if (showSignUp) 10.dp else 24.dp,
                                end = 24.dp,
                                top = 4.dp,
                                bottom = 12.dp,
                            ),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        if (showSignUp) {
                            IconButton(
                                onClick = {
                                    haptic.tap()
                                    showSignUp = false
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
                        // Centred over the login page's centred illustration; the sign-up form
                        // below is left-aligned and has a back button, so it keeps a start header.
                        Column(
                            modifier = Modifier.weight(1f),
                            horizontalAlignment = if (showSignUp) Alignment.Start else Alignment.CenterHorizontally,
                        ) {
                            Text(
                                text = if (showSignUp) {
                                    stringResource(R.string.mensa_login_new_account)
                                } else {
                                    stringResource(R.string.mensa_login_title)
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
                    }

                    AnimatedContent(
                        targetState = showSignUp,
                        transitionSpec = { fadeIn(tween(220)) togetherWith fadeOut(tween(160)) },
                        label = "mensa_modal_mode",
                    ) { signingUp ->
                        if (signingUp) {
                            MensaSignUpRoute(
                                initialEmail = prefillEmail,
                                onActivated = { account ->
                                    if (account != null) {
                                        prefillEmail = account.email
                                        showSignUp = false
                                        onLogin(account.email, account.password)
                                    } else {
                                        showSignUp = false
                                    }
                                },
                            )
                        } else {
                            MensaLoginPage(
                                submitting = loading,
                                onLogin = onLogin,
                                onCreateAccount = { showSignUp = true },
                                initialEmail = prefillEmail,
                            )
                        }
                    }
                }
            }
        }
    }
}

internal fun SignInFailure.toEsse3StringRes(): Int = when (this) {
    SignInFailure.BadCredentials -> R.string.auth_error_bad_credentials
    SignInFailure.NoConnection -> R.string.auth_error_no_connection
    SignInFailure.AlreadySignedIn -> R.string.auth_error_already_signed_in
    SignInFailure.Unknown -> R.string.auth_error_unknown
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun CredentialModalHeader(
    icon: ImageVector,
    iconShape: Shape,
    title: String,
    subtitle: String,
) {
    val scheme = MaterialTheme.colorScheme
    Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Box(
            modifier = Modifier
                .size(48.dp)
                .clip(iconShape)
                .background(scheme.primaryContainer),
            contentAlignment = Alignment.Center,
        ) {
            Icon(
                imageVector = icon,
                contentDescription = null,
                tint = scheme.onPrimaryContainer,
                modifier = Modifier.size(24.dp),
            )
        }
        Column(
            modifier = Modifier.weight(1f),
            verticalArrangement = Arrangement.spacedBy(2.dp),
        ) {
            Text(
                text = title,
                style = MaterialTheme.typography.titleLargeEmphasized,
                fontWeight = FontWeight.Bold,
                color = scheme.onSurface,
            )
            Text(
                text = subtitle,
                style = MaterialTheme.typography.bodySmall,
                color = scheme.onSurfaceVariant,
            )
        }
    }
}
