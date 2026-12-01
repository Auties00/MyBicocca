package it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component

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
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.AlternateEmail
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.LockReset
import androidx.compose.material.icons.outlined.MarkEmailRead
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.LoadingIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentType
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.tooling.preview.PreviewParameter
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.domain.model.mensa.MensaPasswordResetError
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.MensaPasswordResetState
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.MensaPasswordResetViewModel
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.MensaTestTags
import it.attendance100.mybicocca.ui.theme.LocalDarkTheme

/**
 * Native password-reset flow for Fresh & Natural accounts, shared by the Mensa sheet and the
 * onboarding Mensa sheet.
 */
@Composable
internal fun MensaPasswordResetRoute(
    initialEmail: String?,
    onBackToLogin: (email: String) -> Unit,
    modifier: Modifier = Modifier,
) {
    val viewModel: MensaPasswordResetViewModel = hiltViewModel()
    val state by viewModel.state.collectAsStateWithLifecycle()
    LaunchedEffect(viewModel, initialEmail) {
        viewModel.open(initialEmail)
    }
    MensaPasswordResetPage(
        state = state,
        onEmailChange = viewModel::setEmail,
        onSubmit = viewModel::submit,
        onBackToLogin = { onBackToLogin(state.sentToEmail ?: state.email.trim()) },
        onTryAnotherEmail = viewModel::tryAnotherEmail,
        modifier = modifier,
    )
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun MensaPasswordResetPage(
    state: MensaPasswordResetState,
    onEmailChange: (String) -> Unit,
    onSubmit: () -> Unit,
    onBackToLogin: () -> Unit,
    onTryAnotherEmail: () -> Unit,
    modifier: Modifier = Modifier,
) {
    AnimatedContent(
        targetState = state.sentToEmail != null,
        transitionSpec = { fadeIn(tween(220)) togetherWith fadeOut(tween(160)) },
        label = "mensa_reset_step",
        modifier = modifier.testTag(MensaTestTags.RESET_PASSWORD_PAGE),
    ) { sent ->
        if (sent) {
            ResetSentStep(
                email = state.sentToEmail.orEmpty(),
                onBackToLogin = onBackToLogin,
                onTryAnotherEmail = onTryAnotherEmail,
            )
        } else {
            ResetFormStep(
                state = state,
                onEmailChange = onEmailChange,
                onSubmit = onSubmit,
            )
        }
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun ResetFormStep(
    state: MensaPasswordResetState,
    onEmailChange: (String) -> Unit,
    onSubmit: () -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    val dark = LocalDarkTheme.current
    val haptic = rememberHapticManager()
    val brandContainer = if (dark) scheme.primaryContainer else scheme.primary
    val brandContent = if (dark) scheme.onPrimaryContainer else scheme.onPrimary
    val emailError = state.error is MensaPasswordResetError.InvalidEmail ||
        state.error is MensaPasswordResetError.UnknownEmail
    val submit = {
        if (state.canSubmit) {
            haptic.tap()
            onSubmit()
        }
    }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .padding(start = 24.dp, end = 24.dp, bottom = 24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Box(
            modifier = Modifier
                .size(64.dp)
                .clip(CircleShape)
                .background(scheme.primaryContainer),
            contentAlignment = Alignment.Center,
        ) {
            Icon(
                imageVector = Icons.Outlined.LockReset,
                contentDescription = null,
                tint = scheme.onPrimaryContainer,
                modifier = Modifier.size(32.dp),
            )
        }
        Text(
            text = stringResource(R.string.mensa_reset_body),
            style = MaterialTheme.typography.bodyMedium,
            color = scheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
        )
        OutlinedTextField(
            shape = MensaFieldShape,
            value = state.email,
            onValueChange = onEmailChange,
            enabled = !state.submitting,
            singleLine = true,
            isError = emailError,
            label = { Text(stringResource(R.string.mensa_login_email)) },
            leadingIcon = { Icon(Icons.Outlined.AlternateEmail, contentDescription = null) },
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Done),
            keyboardActions = KeyboardActions(onDone = { submit() }),
            modifier = Modifier
                .fillMaxWidth()
                .testTag(MensaTestTags.RESET_PASSWORD_EMAIL)
                .semantics { contentType = ContentType.Username + ContentType.EmailAddress },
        )
        AnimatedVisibility(
            visible = state.error != null,
            enter = expandVertically() + fadeIn(),
            exit = shrinkVertically() + fadeOut(),
        ) {
            state.error?.let { error ->
                Surface(
                    shape = RoundedCornerShape(16.dp),
                    color = scheme.errorContainer,
                    contentColor = scheme.onErrorContainer,
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag(MensaTestTags.RESET_PASSWORD_ERROR),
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
                            text = error.displayMessage(),
                            style = MaterialTheme.typography.bodySmall,
                            fontWeight = FontWeight.Medium,
                            color = scheme.onErrorContainer,
                        )
                    }
                }
            }
        }
        Spacer(Modifier.height(2.dp))
        Button(
            onClick = submit,
            enabled = state.canSubmit,
            shapes = ButtonDefaults.shapes(),
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = ButtonDefaults.MediumContainerHeight)
                .testTag(MensaTestTags.RESET_PASSWORD_SUBMIT),
            contentPadding = ButtonDefaults.MediumContentPadding,
            colors = ButtonDefaults.buttonColors(containerColor = brandContainer, contentColor = brandContent),
        ) {
            if (state.submitting) {
                LoadingIndicator(modifier = Modifier.size(32.dp), color = brandContent)
            } else {
                Text(
                    text = stringResource(R.string.mensa_reset_submit),
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold,
                )
            }
        }
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun ResetSentStep(
    email: String,
    onBackToLogin: () -> Unit,
    onTryAnotherEmail: () -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    val dark = LocalDarkTheme.current
    val haptic = rememberHapticManager()
    val brandContainer = if (dark) scheme.primaryContainer else scheme.primary
    val brandContent = if (dark) scheme.onPrimaryContainer else scheme.onPrimary

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .padding(start = 24.dp, end = 24.dp, bottom = 24.dp)
            .testTag(MensaTestTags.RESET_PASSWORD_SENT),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Box(
            modifier = Modifier
                .size(64.dp)
                .clip(CircleShape)
                .background(scheme.primaryContainer),
            contentAlignment = Alignment.Center,
        ) {
            Icon(
                imageVector = Icons.Outlined.MarkEmailRead,
                contentDescription = null,
                tint = scheme.onPrimaryContainer,
                modifier = Modifier.size(32.dp),
            )
        }
        Text(
            text = stringResource(R.string.mensa_reset_sent_title),
            style = MaterialTheme.typography.titleLarge,
            fontWeight = FontWeight.SemiBold,
            textAlign = TextAlign.Center,
        )
        Text(
            text = stringResource(R.string.mensa_reset_sent_body, email),
            style = MaterialTheme.typography.bodyMedium,
            color = scheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
        )
        Text(
            text = stringResource(R.string.mensa_reset_spam),
            style = MaterialTheme.typography.bodySmall,
            color = scheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
        )
        Spacer(Modifier.height(4.dp))
        Button(
            onClick = { haptic.tap(); onBackToLogin() },
            shapes = ButtonDefaults.shapes(),
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = ButtonDefaults.MediumContainerHeight),
            contentPadding = ButtonDefaults.MediumContentPadding,
            colors = ButtonDefaults.buttonColors(containerColor = brandContainer, contentColor = brandContent),
        ) {
            Text(
                text = stringResource(R.string.mensa_reset_back_to_login),
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.SemiBold,
            )
        }
        TextButton(onClick = { haptic.tap(); onTryAnotherEmail() }) {
            Text(stringResource(R.string.mensa_reset_try_another))
        }
    }
}

@Composable
private fun MensaPasswordResetError.displayMessage(): String = when (this) {
    is MensaPasswordResetError.InvalidEmail -> stringResource(R.string.mensa_reset_error_invalid_email)
    is MensaPasswordResetError.UnknownEmail -> stringResource(R.string.mensa_reset_error_unknown_email)
    is MensaPasswordResetError.CaptchaInvalid -> stringResource(R.string.mensa_reset_error_captcha)
    is MensaPasswordResetError.Unavailable -> stringResource(R.string.mensa_reset_error_unavailable)
    is MensaPasswordResetError.ServerMessage -> message
    MensaPasswordResetError.Network -> stringResource(R.string.mensa_reset_error_network)
}

@Preview(name = "Reset password, empty", widthDp = MENSA_PREVIEW_WIDTH, heightDp = 500)
@Composable
private fun ResetEmptyPreview(@PreviewParameter(MensaPreviewThemeProvider::class) theme: MensaPreviewTheme) {
    MensaPreviewHost(theme) {
        MensaPasswordResetPage(
            state = MensaPasswordResetState(),
            onEmailChange = {},
            onSubmit = {},
            onBackToLogin = {},
            onTryAnotherEmail = {},
        )
    }
}

@Preview(name = "Reset password, error", widthDp = MENSA_PREVIEW_WIDTH, heightDp = 500)
@Composable
private fun ResetErrorPreview(@PreviewParameter(MensaPreviewThemeProvider::class) theme: MensaPreviewTheme) {
    MensaPreviewHost(theme) {
        MensaPasswordResetPage(
            state = MensaPasswordResetState(
                email = "not-an-email",
                error = MensaPasswordResetError.InvalidEmail("La mail inserita non è valida."),
            ),
            onEmailChange = {},
            onSubmit = {},
            onBackToLogin = {},
            onTryAnotherEmail = {},
        )
    }
}

@Preview(name = "Reset password, sent", widthDp = MENSA_PREVIEW_WIDTH, heightDp = 500)
@Composable
private fun ResetSentPreview(@PreviewParameter(MensaPreviewThemeProvider::class) theme: MensaPreviewTheme) {
    MensaPreviewHost(theme) {
        MensaPasswordResetPage(
            state = MensaPasswordResetState(
                email = "m.rossi@campus.unimib.it",
                sentToEmail = "m.rossi@campus.unimib.it",
            ),
            onEmailChange = {},
            onSubmit = {},
            onBackToLogin = {},
            onTryAnotherEmail = {},
        )
    }
}
