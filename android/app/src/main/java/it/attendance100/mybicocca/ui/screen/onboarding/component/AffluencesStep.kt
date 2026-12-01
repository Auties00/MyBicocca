package it.attendance100.mybicocca.ui.screen.onboarding.component

import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.os.DeviceType
import it.attendance100.mybicocca.core.os.LocalDeviceType
import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.core.state.SyncStatus
import it.attendance100.mybicocca.ui.component.modal.ModalSheetController
import it.attendance100.mybicocca.ui.component.modal.PredictiveModalBottomSheet
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingError
import it.attendance100.mybicocca.ui.screen.registry.subscreen.library.LibraryPreviewDefaults
import it.attendance100.mybicocca.ui.screen.registry.subscreen.library.component.LibraryDetailPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.library.component.LoginPage as LibraryLoginPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.library.state.LibraryLoginFeedback
import it.attendance100.mybicocca.ui.screen.registry.subscreen.library.state.LibraryLoginPhase
import kotlinx.coroutines.delay
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingTestTags
import androidx.compose.material.icons.Icons
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.MaterialShapes
import androidx.compose.material3.toShape
import androidx.compose.material.icons.outlined.LocalLibrary
import androidx.compose.material.icons.outlined.LocalLibrary

/**
 * Links the student's library bookings; the e-mail link sign-in happens in [AffluencesLoginModalSheet]. The first launch shows the tour mockup; adding an account shows just the service icon.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun AffluencesStepPage(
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
                AffluencesPreviewScene(deviceType = LocalDeviceType.current)
            } else {
                ServiceIconHero(icon = Icons.Outlined.LocalLibrary, shape = MaterialShapes.SoftBurst.toShape())
            }
        },
        copy = { AffluencesStepCopy() },
        bottomActions = {
            OnboardingSegmentedActionRow(
                primaryText = stringResource(R.string.onboarding_affluences_open_cta),
                primaryLeadingIcon = Icons.Outlined.LocalLibrary,
                primaryTestTag = OnboardingTestTags.AFFLUENCES_OPEN_MODAL,
                onPrimaryClick = onSignIn,
                secondaryText = stringResource(R.string.onboarding_maybe_later),
                onSecondaryClick = onSkip,
                secondaryTestTag = OnboardingTestTags.AFFLUENCES_SKIP,
            )
        },
    )
}

@Composable
internal fun AffluencesStepCopy(
    modifier: Modifier = Modifier,
) {
    CenteredServiceStepCopy(
        title = stringResource(R.string.onboarding_affluences_title),
        body = stringResource(R.string.onboarding_affluences_body),
        modifier = modifier,
    )
}

@Composable
internal fun AffluencesPreviewScene(
    modifier: Modifier = Modifier,
    deviceType: DeviceType = LocalDeviceType.current,
) {
    val library = remember { LibraryPreviewDefaults.Libraries.first() }
    val scrollState = rememberScrollState()

    LaunchedEffect(Unit) {
        while (true) {
            delay(1800L)
            if (scrollState.maxValue > 0) {
                scrollState.animateScrollTo(
                    value = scrollState.maxValue,
                    animationSpec = tween(durationMillis = 1400, easing = FastOutSlowInEasing),
                )
            }
            delay(1800L)
            scrollState.animateScrollTo(
                value = 0,
                animationSpec = tween(durationMillis = 1300, easing = FastOutSlowInEasing),
            )
        }
    }

    OnboardingDeviceFrame(deviceType = deviceType, modifier = modifier) {
        VirtualDeviceViewport(deviceType = deviceType) {
            PreviewSubPageShell(
                title = library.name,
                subtitle = library.secondaryName,
            ) {
                Spacer(Modifier.height(10.dp))
                LibraryDetailPage(
                    library = library,
                    liveStatus = Loadable.Loaded(LibraryPreviewDefaults.LiveStatusOpen),
                    weekHours = Loadable.Loaded(LibraryPreviewDefaults.WeekHours),
                    siteServices = LibraryPreviewDefaults.Services,
                    crowdingWeek = LibraryPreviewDefaults.CrowdingWeekOpen,
                    detailStatus = SyncStatus.Idle,
                    onOpenAddress = {},
                    onPrenota = {},
                    onRetry = {},
                    today = LibraryPreviewDefaults.Today,
                    nowTime = LibraryPreviewDefaults.NowTime,
                    scrollState = scrollState,
                    maxHeight = Dp.Unspecified,
                    modifier = Modifier.fillMaxSize(),
                )
            }
        }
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

@OnboardingPartPreviews
@Composable
private fun AffluencesSheetEnterEmailPreview() = OnboardingSheetPreview {
    LibraryLoginPage(
        email = "m.rossi@campus.unimib.it",
        phase = LibraryLoginPhase.EnterEmail,
        feedback = null,
        onSendEmail = {},
        onResendEmail = {},
        onVerify = {},
        onFeedbackDismiss = {},
        onResume = {},
    )
}

@OnboardingPartPreviews
@Composable
private fun AffluencesSheetAwaitingClickPreview() = OnboardingSheetPreview {
    LibraryLoginPage(
        email = "m.rossi@campus.unimib.it",
        phase = LibraryLoginPhase.AwaitingClick,
        feedback = null,
        onSendEmail = {},
        onResendEmail = {},
        onVerify = {},
        onFeedbackDismiss = {},
        onResume = {},
    )
}

@OnboardingScreenPreviews
@Composable
private fun AffluencesStepPagePreview() {
    OnboardingPreviewTheme {
        AffluencesStepPage(applySystemBarPadding = false, showTourMedia = true, onSignIn = {}, onSkip = {})
    }
}

/** The add-account flow shows the service icon instead of the tour mockup. */
@OnboardingScreenPreviews
@Composable
private fun AffluencesStepPageAddAccountPreview() {
    OnboardingPreviewTheme {
        AffluencesStepPage(applySystemBarPadding = false, showTourMedia = false, onSignIn = {}, onSkip = {})
    }
}
