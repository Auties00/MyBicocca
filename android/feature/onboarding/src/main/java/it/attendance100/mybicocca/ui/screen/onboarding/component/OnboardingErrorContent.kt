package it.attendance100.mybicocca.ui.screen.onboarding.component

import android.content.res.Configuration
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.tooling.preview.Preview
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.domain.model.account.SignInFailure
import it.attendance100.mybicocca.domain.repository.LibraryNoReservationsException
import it.attendance100.mybicocca.domain.repository.MensaInvalidCredentialsException
import it.attendance100.mybicocca.domain.repository.MensaServerMessageException
import it.attendance100.mybicocca.ui.component.feedback.friendlyMessage
import it.attendance100.mybicocca.ui.component.modal.LocalFixedHeightSheet
import it.attendance100.mybicocca.ui.component.modal.ModalSheetController
import it.attendance100.mybicocca.ui.component.modal.PredictiveModalBottomSheet
import it.attendance100.mybicocca.ui.component.modal.SheetHeight
import it.attendance100.mybicocca.ui.component.modal.SheetOutcome
import it.attendance100.mybicocca.ui.component.modal.SheetResultPage
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingError
import it.attendance100.mybicocca.ui.screen.registry.subscreen.library.ext.libraryLinkOutcome
import it.attendance100.mybicocca.ui.theme.BicoccaTheme
import it.attendance100.mybicocca.ui.theme.PreviewBgDark
import kotlinx.coroutines.launch
import java.io.IOException

/** The sheet whose own form an error belongs to, so that sheet can show it in place. */
internal enum class OnboardingErrorHome { Esse3, Affluences, Mensa, None }

internal val OnboardingError.home: OnboardingErrorHome
    get() = when (this) {
        is OnboardingError.Esse3Failed -> OnboardingErrorHome.Esse3
        is OnboardingError.AffluencesSendFailed,
        is OnboardingError.AffluencesVerifyFailed,
        OnboardingError.AffluencesLinkNotOpened,
        -> OnboardingErrorHome.Affluences
        is OnboardingError.MensaLoginFailed -> OnboardingErrorHome.Mensa
        is OnboardingError.ElearningFailed,
        is OnboardingError.ElearningAccountMismatch,
        OnboardingError.ElearningBrowserUnavailable,
        is OnboardingError.CommitFailed,
        -> OnboardingErrorHome.None
    }

private enum class ErrorAction { Retry, Skip }

/**
 * Error screen for a failed onboarding sign-in. Inside a service's own sheet [insideForm] is true
 * and the secondary button returns to that form; in a standalone sheet it closes.
 */
@Composable
internal fun OnboardingErrorContent(
    error: OnboardingError,
    insideForm: Boolean,
    onDismiss: () -> Unit,
    onRetry: () -> Unit,
    modifier: Modifier = Modifier,
    onSkip: (() -> Unit)? = null,
) {
    if (error is OnboardingError.AffluencesSendFailed && error.cause is LibraryNoReservationsException) {
        AffluencesNoBookingsPage(
            email = error.cause.email,
            onContinue = onSkip ?: onDismiss,
            onUseAnotherEmail = if (insideForm) onDismiss else null,
            modifier = modifier,
        )
        return
    }

    val context = LocalContext.current
    val outcome: SheetOutcome.Error
    var action: ErrorAction? = ErrorAction.Retry
    var actionText: String? = null

    when (error) {
        is OnboardingError.Esse3Failed -> outcome = SheetOutcome.Error(
            title = stringResource(R.string.onboarding_error_esse3_title),
            body = stringResource(error.reason.toServiceBody(R.string.onboarding_error_esse3_unknown)),
        )

        is OnboardingError.ElearningFailed -> outcome = SheetOutcome.Error(
            title = stringResource(R.string.onboarding_error_elearning_title),
            body = stringResource(error.reason.toServiceBody(R.string.onboarding_error_elearning_unknown)),
        )

        is OnboardingError.ElearningAccountMismatch -> {
            outcome = SheetOutcome.Error(
                title = stringResource(R.string.onboarding_error_elearning_mismatch_title),
                body = stringResource(R.string.onboarding_error_elearning_mismatch_body, error.esse3, error.elearning),
            )
            actionText = stringResource(R.string.onboarding_error_elearning_mismatch_retry)
        }

        OnboardingError.ElearningBrowserUnavailable -> {
            outcome = SheetOutcome.Error(
                title = stringResource(R.string.onboarding_error_browser_title),
                body = stringResource(R.string.onboarding_elearning_browser_error),
            )
            action = null
        }

        is OnboardingError.AffluencesSendFailed ->
            outcome = error.cause.libraryLinkOutcome(context, stringResource(R.string.library_send_failed))

        is OnboardingError.AffluencesVerifyFailed ->
            outcome = error.cause.libraryLinkOutcome(context, stringResource(R.string.library_login_failed))

        OnboardingError.AffluencesLinkNotOpened -> {
            outcome = SheetOutcome.Error(
                title = stringResource(R.string.library_link_not_opened),
                body = stringResource(R.string.onboarding_error_link_not_opened_body),
            )
            actionText = stringResource(R.string.onboarding_error_check_again)
        }

        is OnboardingError.MensaLoginFailed -> {
            // Retrying needs the password again, so every Mensa error returns to the form.
            action = null
            outcome = when (val cause = error.cause) {
                is MensaInvalidCredentialsException -> SheetOutcome.Error(
                    title = stringResource(R.string.onboarding_error_mensa_credentials_title),
                    body = stringResource(R.string.onboarding_error_mensa_credentials_body),
                )

                is MensaServerMessageException -> SheetOutcome.Error(
                    title = stringResource(R.string.mensa_login_failed),
                    body = cause.serverMessage,
                )

                else -> SheetOutcome.Error(
                    title = stringResource(R.string.mensa_login_failed),
                    body = stringResource(cause.friendlyMessage()),
                )
            }
        }

        is OnboardingError.CommitFailed -> outcome = SheetOutcome.Error(
            title = stringResource(R.string.onboarding_error_commit_title),
            body = stringResource(error.reason.toServiceBody(R.string.auth_error_unknown)),
        )
    }

    SheetResultPage(
        outcome = outcome,
        onDismiss = onDismiss,
        onRetry = when (action) {
            ErrorAction.Retry -> onRetry
            ErrorAction.Skip -> onSkip
            null -> null
        },
        dismissText = stringResource(if (insideForm) R.string.onboarding_back else R.string.common_close),
        retryText = actionText,
        modifier = modifier,
    )
}

/**
 * Crossfades a service sheet's [form] into the error screen while [error] is set. The form's
 * saveable state survives the swap, so "Back" returns to what the user typed.
 */
@Composable
internal fun FormOrError(
    error: OnboardingError?,
    onDismissError: () -> Unit,
    onRetry: () -> Unit,
    modifier: Modifier = Modifier,
    onSkip: (() -> Unit)? = null,
    form: @Composable () -> Unit,
) {
    val holder = rememberSaveableStateHolder()
    val fixedHeight = LocalFixedHeightSheet.current
    AnimatedContent(
        targetState = error,
        contentKey = { it != null },
        transitionSpec = { fadeIn(tween(220, delayMillis = 60)) togetherWith fadeOut(tween(140)) },
        label = "onboarding_form_or_error",
        modifier = modifier.then(if (fixedHeight) Modifier.fillMaxSize() else Modifier.fillMaxWidth()),
    ) { shown ->
        if (shown != null) {
            OnboardingErrorContent(
                error = shown,
                insideForm = true,
                onDismiss = onDismissError,
                onRetry = onRetry,
                onSkip = onSkip,
                modifier = (if (fixedHeight) Modifier.fillMaxSize() else Modifier.fillMaxWidth())
                    .navigationBarsPadding(),
            )
        } else {
            holder.SaveableStateProvider("form") { form() }
        }
    }
}

/** Standalone sheet for errors of steps that have no sheet of their own (E-Learning, setup). */
@Composable
internal fun OnboardingErrorModalSheet(
    error: OnboardingError,
    controller: ModalSheetController,
    onDismiss: () -> Unit,
    onRetry: () -> Unit,
    onSkip: (() -> Unit)? = null,
) {
    val scope = rememberCoroutineScope()
    PredictiveModalBottomSheet(
        onDismiss = onDismiss,
        height = SheetHeight.WrapContent,
        controller = controller,
    ) {
        OnboardingErrorContent(
            error = error,
            insideForm = false,
            onDismiss = {
                scope.launch {
                    controller.hide()
                    onDismiss()
                }
            },
            onRetry = {
                scope.launch {
                    controller.hide()
                    onRetry()
                }
            },
            onSkip = onSkip?.let { skip ->
                {
                    scope.launch {
                        controller.hide()
                        skip()
                    }
                }
            },
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding(),
        )
    }
}

private fun SignInFailure.toServiceBody(unknownRes: Int): Int = when (this) {
    SignInFailure.BadCredentials -> R.string.onboarding_elearning_error_invalid
    SignInFailure.NoConnection -> R.string.auth_error_no_connection
    SignInFailure.AlreadySignedIn -> R.string.auth_error_already_signed_in
    SignInFailure.IncompleteElearning -> R.string.auth_error_elearning_incomplete
    SignInFailure.Unknown -> unknownRes
}

@Preview(name = "Affluences no bookings · Light", showBackground = true)
@Composable
private fun OnboardingErrorNoBookingsLightPreview() {
    BicoccaTheme(dark = false) {
        OnboardingErrorContent(
            error = OnboardingError.AffluencesSendFailed(LibraryNoReservationsException("m.rossi@campus.unimib.it")),
            insideForm = true,
            onDismiss = {},
            onRetry = {},
            onSkip = {},
        )
    }
}

@Preview(name = "Affluences no bookings · Dark", showBackground = true, uiMode = Configuration.UI_MODE_NIGHT_YES, backgroundColor = PreviewBgDark)
@Composable
private fun OnboardingErrorNoBookingsDarkPreview() {
    BicoccaTheme(dark = true) {
        OnboardingErrorContent(
            error = OnboardingError.AffluencesSendFailed(LibraryNoReservationsException("m.rossi@campus.unimib.it")),
            insideForm = true,
            onDismiss = {},
            onRetry = {},
            onSkip = {},
        )
    }
}

@Preview(name = "E-Learning offline · Light", showBackground = true)
@Composable
private fun OnboardingErrorOfflinePreview() {
    BicoccaTheme(dark = false) {
        OnboardingErrorContent(
            error = OnboardingError.AffluencesVerifyFailed(IOException()),
            insideForm = false,
            onDismiss = {},
            onRetry = {},
        )
    }
}

@Preview(name = "E-Learning other account · Light", showBackground = true)
@Composable
private fun OnboardingErrorElearningMismatchLightPreview() {
    BicoccaTheme(dark = false) {
        OnboardingErrorContent(
            error = OnboardingError.ElearningAccountMismatch(
                esse3 = "m.rossi@campus.unimib.it",
                elearning = "l.bianchi@campus.unimib.it",
            ),
            insideForm = false,
            onDismiss = {},
            onRetry = {},
        )
    }
}

@Preview(name = "E-Learning other account · Dark", showBackground = true, uiMode = Configuration.UI_MODE_NIGHT_YES, backgroundColor = PreviewBgDark)
@Composable
private fun OnboardingErrorElearningMismatchDarkPreview() {
    BicoccaTheme(dark = true) {
        OnboardingErrorContent(
            error = OnboardingError.ElearningAccountMismatch(
                esse3 = "m.rossi@campus.unimib.it",
                elearning = "l.bianchi@campus.unimib.it",
            ),
            insideForm = false,
            onDismiss = {},
            onRetry = {},
        )
    }
}
