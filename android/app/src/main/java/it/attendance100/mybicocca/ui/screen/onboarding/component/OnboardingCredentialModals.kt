package it.attendance100.mybicocca.ui.screen.onboarding.component

import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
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
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.School
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialShapes
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.toShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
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
import it.attendance100.mybicocca.ui.component.input.PasswordTextField
import it.attendance100.mybicocca.ui.component.modal.ModalSheetController
import it.attendance100.mybicocca.ui.component.modal.PredictiveModalBottomSheet
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingTestTags
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingUiState
import it.attendance100.mybicocca.ui.screen.onboarding.ServiceConnectionState
import it.attendance100.mybicocca.ui.screen.registry.subscreen.library.component.LoginPage as LibraryLoginPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.library.state.LibraryLoginPhase
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component.MensaLoginPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component.MensaSignUpRoute

private val ModalFieldShape = RoundedCornerShape(16.dp)

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun Esse3LoginModalSheet(
    emailInput: String,
    emailError: Boolean,
    password: String,
    connectionState: ServiceConnectionState,
    controller: ModalSheetController,
    onEmailChange: (String) -> Unit,
    onPasswordChange: (String) -> Unit,
    onConnect: () -> Unit,
    onDismiss: () -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    val keyboard = LocalSoftwareKeyboardController.current
    val loading = connectionState == ServiceConnectionState.Loading
    val showDefaultSuffix = '@' !in emailInput

    PredictiveModalBottomSheet(
        onDismiss = onDismiss,
        controller = controller,
        gesturesEnabled = !loading,
        confirmDismiss = { !loading },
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
                isError = emailError,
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
                    .semantics { contentType = ContentType.EmailAddress },
            )

            PasswordTextField(
                value = password,
                onValueChange = onPasswordChange,
                enabled = !loading,
                shape = ModalFieldShape,
                labelRes = R.string.onboarding_esse3_password_label,
                leadingIcon = { Icon(Icons.Outlined.Lock, contentDescription = null) },
                imeAction = ImeAction.Done,
                onImeAction = {
                    if (emailInput.isNotBlank() && password.isNotBlank()) {
                        keyboard?.hide()
                        onConnect()
                    }
                },
                modifier = Modifier
                    .fillMaxWidth()
                    .testTag(OnboardingTestTags.ESSE3_PASSWORD),
            )

            Spacer(Modifier.height(4.dp))

            OnboardingPrimaryButton(
                text = stringResource(R.string.onboarding_esse3_cta),
                enabled = emailInput.isNotBlank() && password.isNotBlank(),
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

@Composable
internal fun AffluencesLoginModalSheet(
    email: String,
    connectionState: ServiceConnectionState,
    controller: ModalSheetController,
    onSendVerification: () -> Unit,
    onVerifyLink: () -> Unit,
    onDismiss: () -> Unit,
) {
    val loading = connectionState == ServiceConnectionState.Loading
    var linkSent by rememberSaveable { mutableStateOf(connectionState == ServiceConnectionState.AwaitingAction) }
    LaunchedEffect(connectionState) {
        if (connectionState == ServiceConnectionState.AwaitingAction) linkSent = true
    }

    val phase = when (connectionState) {
        ServiceConnectionState.Loading -> if (linkSent) LibraryLoginPhase.Verifying else LibraryLoginPhase.Sending
        ServiceConnectionState.AwaitingAction -> LibraryLoginPhase.AwaitingClick
        else -> LibraryLoginPhase.EnterEmail
    }

    PredictiveModalBottomSheet(
        onDismiss = onDismiss,
        controller = controller,
        gesturesEnabled = !loading,
        confirmDismiss = { !loading },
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
                feedback = null,
                onSendEmail = onSendVerification,
                onResendEmail = onSendVerification,
                onVerify = onVerifyLink,
                onFeedbackDismiss = {},
            )
        }
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun MensaLoginModalSheet(
    initialEmail: String,
    connectionState: ServiceConnectionState,
    controller: ModalSheetController,
    onLogin: (email: String, password: String) -> Unit,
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

        Column(
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .imePadding(),
        ) {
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
                Column(modifier = Modifier.weight(1f)) {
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
