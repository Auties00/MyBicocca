package it.attendance100.mybicocca.ui.screen.account.signin

import androidx.annotation.StringRes
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Login
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialShapes
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.toShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import it.attendance100.mybicocca.core.os.rememberBrowserSignIn
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.data.auth.ElearningAuthenticator
import it.attendance100.mybicocca.domain.model.account.AccountService
import it.attendance100.mybicocca.domain.model.account.EndedAccess
import it.attendance100.mybicocca.domain.model.account.SignInFailure
import it.attendance100.mybicocca.ui.component.button.ConnectedButtonPair
import it.attendance100.mybicocca.ui.component.button.TextButton
import it.attendance100.mybicocca.ui.component.input.PasswordTextField
import it.attendance100.mybicocca.ui.component.modal.PredictiveModalBottomSheet
import it.attendance100.mybicocca.ui.component.modal.SheetHeight
import it.attendance100.mybicocca.ui.theme.LocalIsOnline
import it.attendance100.mybicocca.ui.theme.accentText

object SignInAgainTestTags {
    const val WINDOW = "sign_in_again_window"
    const val PASSWORD = "sign_in_again_password"
    const val SIGN_IN = "sign_in_again_sign_in"
    const val ERROR = "sign_in_again_error"
    const val BAR = "sign_in_again_bar"
    const val BAR_ACTION = "sign_in_again_bar_action"
}

/** The window "Accedi di nuovo", shown over the app while the active account needs it. */
@Composable
fun SignInAgainWindow(viewModel: SignInAgainViewModel = hiltViewModel()) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val toolbarColor = MaterialTheme.colorScheme.surface.toArgb()
    val browser = rememberBrowserSignIn { viewModel.onBrowserRedirect(it.toString()) }
    LaunchedEffect(viewModel) {
        viewModel.browser.collect { request ->
            val opened = browser.launch(
                url = request.url,
                redirectScheme = ElearningAuthenticator.CALLBACK_SCHEME,
                toolbarColor = toolbarColor,
                private = request.private,
            )
            if (!opened) viewModel.onNoBrowser()
        }
    }
    if (!state.windowOpen) return
    PredictiveModalBottomSheet(
        onDismiss = viewModel::putOff,
        height = SheetHeight.WrapContent,
        gesturesEnabled = !state.busy,
        confirmDismiss = { !state.busy },
    ) {
        SignInAgainContent(
            state = state,
            onPassword = viewModel::setPassword,
            onSignIn = viewModel::signIn,
            onLater = viewModel::putOff,
        )
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun SignInAgainContent(
    state: SignInAgainUiState,
    onPassword: (String) -> Unit,
    onSignIn: () -> Unit,
    onLater: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val service = state.service ?: return
    val scheme = MaterialTheme.colorScheme
    val keyboard = LocalSoftwareKeyboardController.current
    val withPassword = service == AccountService.ESSE3
    val canSignIn = !state.busy && LocalIsOnline.current && (!withPassword || state.password.isNotBlank())
    val submit = {
        keyboard?.hide()
        onSignIn()
    }

    Column(
        modifier = modifier
            .fillMaxWidth()
            .navigationBarsPadding()
            .imePadding()
            .padding(start = 24.dp, end = 24.dp, top = 4.dp, bottom = 24.dp)
            .testTag(SignInAgainTestTags.WINDOW),
        verticalArrangement = Arrangement.spacedBy(20.dp),
    ) {
        Column(
            modifier = Modifier
                .weight(1f, fill = false)
                .fillMaxWidth()
                .verticalScroll(rememberScrollState()),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Box(
                modifier = Modifier
                    .size(64.dp)
                    .clip(MaterialShapes.Cookie9Sided.toShape())
                    .background(scheme.primaryContainer),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    imageVector = if (withPassword) Icons.Outlined.Lock else Icons.AutoMirrored.Outlined.Login,
                    contentDescription = null,
                    tint = scheme.onPrimaryContainer,
                    modifier = Modifier.size(30.dp),
                )
            }
            if (state.steps > 1) {
                Text(
                    text = stringResource(R.string.sign_in_again_step, state.step, state.steps),
                    style = MaterialTheme.typography.labelLarge,
                    color = scheme.accentText(),
                )
            }
            Text(
                text = stringResource(R.string.sign_in_again_title),
                style = MaterialTheme.typography.headlineSmallEmphasized,
                color = scheme.onSurface,
                textAlign = TextAlign.Center,
                modifier = Modifier.semantics { heading() },
            )
            Text(
                text = stringResource(
                    when {
                        !withPassword -> R.string.sign_in_again_elearning_body
                        state.ended?.passwordSaved == false -> R.string.sign_in_again_esse3_stopped
                        else -> R.string.sign_in_again_esse3_body
                    },
                ),
                style = MaterialTheme.typography.bodyLarge,
                color = scheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
            )
            // Which account, for a phone with several.
            Text(
                text = state.username,
                style = MaterialTheme.typography.titleSmall,
                color = scheme.onSurface,
                textAlign = TextAlign.Center,
            )
            if (withPassword) {
                PasswordTextField(
                    value = state.password,
                    onValueChange = onPassword,
                    enabled = !state.busy,
                    isError = (state.error as? SignInAgainError.Failed)?.reason == SignInFailure.BadCredentials,
                    shape = RoundedCornerShape(16.dp),
                    leadingIcon = { Icon(Icons.Outlined.Lock, contentDescription = null) },
                    imeAction = ImeAction.Done,
                    onImeAction = { if (canSignIn) submit() },
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag(SignInAgainTestTags.PASSWORD),
                )
            }
            AnimatedVisibility(
                visible = state.error != null,
                enter = expandVertically() + fadeIn(),
                exit = shrinkVertically() + fadeOut(),
            ) {
                state.error?.let { ErrorCard(it.text()) }
            }
        }
        ConnectedButtonPair(
            secondary = { Text(stringResource(R.string.sign_in_again_later), textAlign = TextAlign.Center) },
            onSecondary = onLater,
            secondaryEnabled = !state.busy,
            primary = {
                if (state.busy) {
                    CircularProgressIndicator(
                        color = LocalContentColor.current,
                        strokeWidth = 2.dp,
                        modifier = Modifier.size(20.dp),
                    )
                } else {
                    Text(stringResource(R.string.sign_in_again_action), textAlign = TextAlign.Center)
                }
            },
            onPrimary = submit,
            primaryEnabled = canSignIn,
            modifier = Modifier.testTag(SignInAgainTestTags.SIGN_IN),
        )
    }
}

@Composable
private fun ErrorCard(text: String) {
    val scheme = MaterialTheme.colorScheme
    Surface(
        shape = RoundedCornerShape(16.dp),
        color = scheme.errorContainer,
        contentColor = scheme.onErrorContainer,
        modifier = Modifier
            .fillMaxWidth()
            .testTag(SignInAgainTestTags.ERROR)
            .semantics { liveRegion = LiveRegionMode.Polite },
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 14.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Icon(Icons.Outlined.ErrorOutline, contentDescription = null, modifier = Modifier.size(20.dp))
            Text(text = text, style = MaterialTheme.typography.bodyMedium)
        }
    }
}

@Composable
private fun SignInAgainError.text(): String = when (this) {
    is SignInAgainError.Failed -> stringResource(if (service == AccountService.ESSE3) reason.esse3Text() else reason.elearningText())
    is SignInAgainError.OtherAccount -> stringResource(R.string.onboarding_error_elearning_mismatch_body, account, signedInAs)
    SignInAgainError.NoBrowser -> stringResource(R.string.onboarding_elearning_browser_error)
}

@StringRes
private fun SignInFailure.esse3Text(): Int = when (this) {
    SignInFailure.BadCredentials -> R.string.sign_in_again_esse3_wrong_password
    SignInFailure.NoConnection -> R.string.auth_error_no_connection
    SignInFailure.AlreadySignedIn, SignInFailure.IncompleteElearning, SignInFailure.Unknown -> R.string.sign_in_again_esse3_unavailable
}

@StringRes
private fun SignInFailure.elearningText(): Int = when (this) {
    SignInFailure.BadCredentials -> R.string.onboarding_elearning_error_invalid
    SignInFailure.NoConnection -> R.string.auth_error_no_connection
    SignInFailure.IncompleteElearning -> R.string.auth_error_elearning_incomplete
    SignInFailure.AlreadySignedIn, SignInFailure.Unknown -> R.string.onboarding_error_elearning_unknown
}

/** What stays above the bottom bar after "Più tardi": what no longer updates, and the way back. */
@Composable
fun SignInAgainBar(visible: Boolean, modifier: Modifier = Modifier, viewModel: SignInAgainViewModel = hiltViewModel()) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    AnimatedVisibility(
        visible = visible && state.barShown,
        enter = expandVertically() + fadeIn(),
        exit = shrinkVertically() + fadeOut(),
        modifier = modifier,
    ) {
        state.ended?.let { SignInAgainBarContent(it, onSignIn = viewModel::reopen) }
    }
}

@Composable
fun SignInAgainBarContent(ended: EndedAccess, onSignIn: () -> Unit, modifier: Modifier = Modifier) {
    val scheme = MaterialTheme.colorScheme
    Surface(
        shape = RoundedCornerShape(20.dp),
        color = scheme.secondaryContainer,
        contentColor = scheme.onSecondaryContainer,
        modifier = modifier
            .fillMaxWidth()
            .padding(horizontal = 12.dp, vertical = 8.dp)
            .testTag(SignInAgainTestTags.BAR),
    ) {
        Row(
            modifier = Modifier.padding(start = 16.dp, end = 8.dp, top = 6.dp, bottom = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Text(
                text = stringResource(
                    when {
                        ended.services.size > 1 -> R.string.sign_in_again_both_stopped
                        AccountService.ESSE3 in ended.services -> R.string.sign_in_again_esse3_stopped
                        else -> R.string.sign_in_again_elearning_stopped
                    },
                ),
                style = MaterialTheme.typography.bodyMedium,
                modifier = Modifier.weight(1f),
            )
            TextButton(
                onClick = onSignIn,
                colors = ButtonDefaults.textButtonColors(contentColor = LocalContentColor.current),
                modifier = Modifier.testTag(SignInAgainTestTags.BAR_ACTION),
            ) {
                Text(stringResource(R.string.sign_in_again_action))
            }
        }
    }
}
