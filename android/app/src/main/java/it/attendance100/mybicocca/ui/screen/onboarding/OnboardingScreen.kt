package it.attendance100.mybicocca.ui.screen.onboarding

import android.content.res.Configuration
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.ContentTransform
import androidx.compose.animation.SizeTransform
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.isImeVisible
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.LocalViewModelStoreOwner
import it.attendance100.mybicocca.core.os.ProvideHapticManager
import it.attendance100.mybicocca.core.os.launchCustomTab
import it.attendance100.mybicocca.ui.screen.onboarding.component.AccountProtectionStepPage
import it.attendance100.mybicocca.ui.screen.onboarding.component.AccountSetupStepBody
import it.attendance100.mybicocca.ui.screen.onboarding.component.AffluencesStepBody
import it.attendance100.mybicocca.ui.screen.onboarding.component.CompleteStepBody
import it.attendance100.mybicocca.ui.screen.onboarding.component.ElearningStepBody
import it.attendance100.mybicocca.ui.screen.onboarding.component.Esse3StepBody
import it.attendance100.mybicocca.ui.screen.onboarding.component.MensaStepBody
import it.attendance100.mybicocca.ui.screen.onboarding.component.OnboardingBottomActionDock
import it.attendance100.mybicocca.ui.screen.onboarding.component.OnboardingExpandedVideoPane
import it.attendance100.mybicocca.ui.screen.onboarding.component.OnboardingFullPhoneVideo
import it.attendance100.mybicocca.ui.screen.onboarding.component.OnboardingPeekPhoneVideo
import it.attendance100.mybicocca.ui.screen.onboarding.component.OnboardingTopBar
import it.attendance100.mybicocca.ui.screen.onboarding.component.OptionalServicesStepBody
import it.attendance100.mybicocca.ui.screen.onboarding.component.StepBottomActions
import it.attendance100.mybicocca.ui.screen.onboarding.component.WelcomeStepCopy
import it.attendance100.mybicocca.ui.screen.onboarding.component.previewAspectRatio
import it.attendance100.mybicocca.ui.screen.onboarding.component.previewVideoRes
import it.attendance100.mybicocca.ui.theme.BicoccaTheme
import it.attendance100.mybicocca.ui.theme.LocalDarkTheme
import it.attendance100.mybicocca.ui.theme.PreviewBgDark

@Composable
fun OnboardingScreen(
    onFinished: () -> Unit,
    modifier: Modifier = Modifier,
    viewModel: OnboardingViewModel = hiltViewModel(
        checkNotNull(LocalViewModelStoreOwner.current) {
            "No ViewModelStoreOwner was provided via LocalViewModelStoreOwner"
        },
        null,
    ),
) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val toolbarColor = MaterialTheme.colorScheme.surface.toArgb()

    LaunchedEffect(viewModel) {
        viewModel.configure(OnboardingMode.FirstLaunch)
    }

    LaunchedEffect(viewModel) {
        viewModel.events.collect { event ->
            when (event) {
                is OnboardingEvent.OpenCustomTab -> context.launchCustomTab(event.url, toolbarColor)
                OnboardingEvent.Completed -> onFinished()
            }
        }
    }

    BackHandler(enabled = state.canGoBack && !state.hasInFlightWork) {
        viewModel.previousStep()
    }

    OnboardingContent(
        state = state,
        morphWordmark = true,
        applySystemBarPadding = true,
        onClose = null,
        callbacks = viewModel.toCallbacks(),
        modifier = modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.surface),
    )
}

@Composable
fun AddAccountOnboardingSheet(
    onFinished: () -> Unit,
    onCancel: () -> Unit,
    modifier: Modifier = Modifier,
    viewModel: OnboardingViewModel = hiltViewModel(),
) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val toolbarColor = MaterialTheme.colorScheme.surface.toArgb()

    LaunchedEffect(viewModel) {
        viewModel.configure(OnboardingMode.AddAccount)
    }

    DisposableEffect(viewModel) {
        onDispose { viewModel.reset(OnboardingMode.AddAccount) }
    }

    LaunchedEffect(viewModel) {
        viewModel.events.collect { event ->
            when (event) {
                is OnboardingEvent.OpenCustomTab -> context.launchCustomTab(event.url, toolbarColor)
                OnboardingEvent.Completed -> onFinished()
            }
        }
    }

    BackHandler(enabled = state.canGoBack && !state.hasInFlightWork) {
        viewModel.previousStep()
    }

    OnboardingContent(
        state = state,
        morphWordmark = false,
        applySystemBarPadding = true,
        onClose = { if (!state.hasInFlightWork) onCancel() },
        callbacks = viewModel.toCallbacks(),
        modifier = modifier,
    )
}

internal class OnboardingCallbacks(
    val onBack: () -> Unit = {},
    val onNext: () -> Unit = {},
    val onEmailChange: (String) -> Unit = {},
    val onEnableProtection: () -> Unit = {},
    val onSkipProtection: () -> Unit = {},
    val onSelectProtectionTimeout: (Int) -> Unit = {},
    val onConfirmProtectionTimeout: () -> Unit = {},
    val onCompleteProtection: (Boolean) -> Unit = {},
    val onEsse3PasswordChange: (String) -> Unit = {},
    val onConnectEsse3: () -> Unit = {},
    val onLaunchElearning: () -> Unit = {},
    val onSendAffluences: () -> Unit = {},
    val onVerifyAffluences: () -> Unit = {},
    val onSkipAffluences: () -> Unit = {},
    val onMensaEmailChange: (String) -> Unit = {},
    val onMensaPasswordChange: (String) -> Unit = {},
    val onConnectMensa: () -> Unit = {},
    val onSkipMensa: () -> Unit = {},
    val onFinish: () -> Unit = {},
)

private fun OnboardingViewModel.toCallbacks(): OnboardingCallbacks = OnboardingCallbacks(
    onBack = ::previousStep,
    onNext = ::nextStep,
    onEmailChange = ::setEmail,
    onEnableProtection = ::enableProtection,
    onSkipProtection = ::skipProtection,
    onSelectProtectionTimeout = ::selectProtectionTimeout,
    onConfirmProtectionTimeout = ::confirmProtectionTimeout,
    onCompleteProtection = ::completeProtection,
    onEsse3PasswordChange = ::setEsse3Password,
    onConnectEsse3 = ::connectEsse3,
    onLaunchElearning = ::launchElearningBrowserLogin,
    onSendAffluences = ::sendAffluencesVerification,
    onVerifyAffluences = ::verifyAffluencesLink,
    onSkipAffluences = ::skipAffluences,
    onMensaEmailChange = ::setMensaEmail,
    onMensaPasswordChange = ::setMensaPassword,
    onConnectMensa = ::connectMensa,
    onSkipMensa = ::skipMensa,
    onFinish = ::finishOnboarding,
)

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun OnboardingContent(
    state: OnboardingUiState,
    morphWordmark: Boolean,
    applySystemBarPadding: Boolean,
    onClose: (() -> Unit)?,
    callbacks: OnboardingCallbacks,
    modifier: Modifier = Modifier,
) {
    val motion = MaterialTheme.motionScheme
    val dark = LocalDarkTheme.current
    val imeVisible = WindowInsets.isImeVisible
    val step = state.currentStep
    val showTourMedia = state.mode == OnboardingMode.FirstLaunch

    Column(
        modifier = modifier
            .fillMaxSize()
            .then(if (applySystemBarPadding) Modifier.statusBarsPadding() else Modifier)
            .testTag(OnboardingTestTags.ROOT),
    ) {
        if (step != OnboardingStep.Welcome || onClose != null) {
            OnboardingTopBar(
                canGoBack = state.canGoBack,
                showProgress = step != OnboardingStep.Welcome,
                currentStepNumber = state.trackedStepNumber,
                totalSteps = state.trackedStepTotal,
                onBack = callbacks.onBack,
                onClose = onClose,
                modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
            )
        }

        BoxWithConstraints(
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth(),
        ) {
            val wideViewport = maxWidth >= 600.dp

            AnimatedContent(
                targetState = step,
                transitionSpec = { paperSlideTransition(forward = state.navigatingForward) },
                contentKey = { it },
                label = "onboarding_paper_sheet",
                modifier = Modifier.fillMaxSize(),
            ) { currentStep ->
                if (currentStep == OnboardingStep.AccountProtection) {
                    AccountProtectionStepPage(
                        draft = state.protection,
                        stage = state.protectionStage,
                        forward = state.protectionStageForward,
                        applySystemBarPadding = applySystemBarPadding,
                        onEnableLock = callbacks.onEnableProtection,
                        onSkipLock = callbacks.onSkipProtection,
                        onSelectTimeout = callbacks.onSelectProtectionTimeout,
                        onConfirmTimeout = callbacks.onConfirmProtectionTimeout,
                        onCompletePrivateScreen = callbacks.onCompleteProtection,
                    )
                    return@AnimatedContent
                }

                val videoRes = if (showTourMedia) currentStep.previewVideoRes(dark) else null
                val expanded = wideViewport && videoRes != null

                if (expanded) {
                    Row(
                        modifier = Modifier
                            .fillMaxSize()
                            .padding(horizontal = 28.dp, vertical = 12.dp),
                        horizontalArrangement = Arrangement.spacedBy(28.dp),
                    ) {
                        OnboardingExpandedVideoPane(
                            step = currentStep,
                            modifier = Modifier
                                .weight(0.46f)
                                .fillMaxHeight()
                                .padding(bottom = 16.dp),
                        )
                        Column(
                            modifier = Modifier
                                .weight(0.54f)
                                .fillMaxHeight(),
                        ) {
                            Box(
                                modifier = Modifier
                                    .weight(1f)
                                    .fillMaxWidth()
                                    .verticalScroll(rememberScrollState()),
                                contentAlignment = Alignment.CenterStart,
                            ) {
                                StepBody(
                                    step = currentStep,
                                    state = state,
                                    morphWordmark = morphWordmark,
                                    centeredWelcome = false,
                                    callbacks = callbacks,
                                    modifier = Modifier.widthIn(max = 440.dp),
                                )
                            }
                            OnboardingBottomActionDock(
                                applySystemBarPadding = applySystemBarPadding,
                                modifier = Modifier.widthIn(max = 440.dp),
                            ) {
                                StepBottomActions(
                                    step = currentStep,
                                    state = state,
                                    onStart = callbacks.onNext,
                                    onNext = callbacks.onNext,
                                    onConnectEsse3 = callbacks.onConnectEsse3,
                                    onLaunchElearning = callbacks.onLaunchElearning,
                                    onSendAffluences = callbacks.onSendAffluences,
                                    onVerifyAffluences = callbacks.onVerifyAffluences,
                                    onSkipAffluences = callbacks.onSkipAffluences,
                                    onConnectMensa = callbacks.onConnectMensa,
                                    onSkipMensa = callbacks.onSkipMensa,
                                    onFinish = callbacks.onFinish,
                                )
                            }
                        }
                    }
                } else {
                    Column(
                        modifier = Modifier.fillMaxSize(),
                        horizontalAlignment = Alignment.CenterHorizontally,
                    ) {
                        if (currentStep == OnboardingStep.Welcome && videoRes != null) {
                            Column(
                                modifier = Modifier
                                    .weight(1f)
                                    .fillMaxWidth()
                                    .padding(horizontal = 24.dp),
                                horizontalAlignment = Alignment.CenterHorizontally,
                            ) {
                                Spacer(Modifier.height(16.dp))
                                Box(
                                    modifier = Modifier
                                        .weight(1f)
                                        .fillMaxWidth(),
                                    contentAlignment = Alignment.Center,
                                ) {
                                    OnboardingFullPhoneVideo(
                                        videoRes = videoRes,
                                        aspectRatio = currentStep.previewAspectRatio(),
                                        modifier = Modifier.fillMaxHeight(0.94f),
                                    )
                                }
                                Spacer(Modifier.height(20.dp))
                                WelcomeStepCopy(
                                    morphWordmark = morphWordmark,
                                    centered = true,
                                    modifier = Modifier.widthIn(max = 420.dp),
                                )
                                Spacer(Modifier.height(8.dp))
                            }
                        } else {
                            Column(
                                modifier = Modifier
                                    .weight(1f)
                                    .fillMaxWidth()
                                    .verticalScroll(rememberScrollState())
                                    .padding(horizontal = 24.dp, vertical = 8.dp),
                                horizontalAlignment = Alignment.CenterHorizontally,
                            ) {
                                if (videoRes != null) {
                                    AnimatedVisibility(
                                        visible = !imeVisible,
                                        enter = expandVertically(motion.defaultSpatialSpec()) + fadeIn(motion.defaultEffectsSpec()),
                                        exit = shrinkVertically(motion.fastSpatialSpec()) + fadeOut(motion.fastEffectsSpec()),
                                    ) {
                                        OnboardingPeekPhoneVideo(
                                            videoRes = videoRes,
                                            aspectRatio = currentStep.previewAspectRatio(),
                                            modifier = Modifier.padding(bottom = 16.dp),
                                        )
                                    }
                                }
                                StepBody(
                                    step = currentStep,
                                    state = state,
                                    morphWordmark = morphWordmark,
                                    centeredWelcome = true,
                                    callbacks = callbacks,
                                    modifier = Modifier.widthIn(max = 460.dp),
                                )
                                Spacer(Modifier.height(12.dp))
                            }
                        }

                        OnboardingBottomActionDock(
                            applySystemBarPadding = applySystemBarPadding,
                            modifier = Modifier.widthIn(max = 460.dp),
                        ) {
                            StepBottomActions(
                                step = currentStep,
                                state = state,
                                onStart = callbacks.onNext,
                                onNext = callbacks.onNext,
                                onConnectEsse3 = callbacks.onConnectEsse3,
                                onLaunchElearning = callbacks.onLaunchElearning,
                                onSendAffluences = callbacks.onSendAffluences,
                                onVerifyAffluences = callbacks.onVerifyAffluences,
                                onSkipAffluences = callbacks.onSkipAffluences,
                                onConnectMensa = callbacks.onConnectMensa,
                                onSkipMensa = callbacks.onSkipMensa,
                                onFinish = callbacks.onFinish,
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun StepBody(
    step: OnboardingStep,
    state: OnboardingUiState,
    morphWordmark: Boolean,
    centeredWelcome: Boolean,
    callbacks: OnboardingCallbacks,
    modifier: Modifier = Modifier,
) {
    when (step) {
        OnboardingStep.Welcome -> WelcomeStepCopy(
            morphWordmark = morphWordmark,
            centered = centeredWelcome,
            modifier = modifier,
        )
        OnboardingStep.AccountSetup -> AccountSetupStepBody(
            state = state,
            onEmailChange = callbacks.onEmailChange,
            onSubmit = callbacks.onNext,
            modifier = modifier,
        )
        OnboardingStep.AccountProtection -> Unit
        OnboardingStep.Esse3 -> Esse3StepBody(
            email = state.normalizedEmail,
            password = state.esse3Password,
            connectionState = state.esse3State,
            onPasswordChange = callbacks.onEsse3PasswordChange,
            onConnect = callbacks.onConnectEsse3,
            modifier = modifier,
        )
        OnboardingStep.Elearning -> ElearningStepBody(
            connectionState = state.elearningState,
            modifier = modifier,
        )
        OnboardingStep.Affluences -> AffluencesStepBody(
            email = state.normalizedEmail,
            connectionState = state.affluencesState,
            modifier = modifier,
        )
        OnboardingStep.Mensa -> MensaStepBody(
            email = state.effectiveMensaEmail,
            password = state.mensaPassword,
            connectionState = state.mensaState,
            onEmailChange = callbacks.onMensaEmailChange,
            onPasswordChange = callbacks.onMensaPasswordChange,
            onConnect = callbacks.onConnectMensa,
            modifier = modifier,
        )
        OnboardingStep.OptionalServices -> OptionalServicesStepBody(
            state = state,
            onSendAffluences = callbacks.onSendAffluences,
            onVerifyAffluences = callbacks.onVerifyAffluences,
            onMensaEmailChange = callbacks.onMensaEmailChange,
            onMensaPasswordChange = callbacks.onMensaPasswordChange,
            onConnectMensa = callbacks.onConnectMensa,
            modifier = modifier,
        )
        OnboardingStep.Complete -> CompleteStepBody(
            state = state,
            modifier = modifier,
        )
    }
}

// Full-width coupled slide so outgoing and incoming steps glide edge-to-edge as one continuous sheet.
private fun paperSlideTransition(forward: Boolean): ContentTransform {
    val spec = tween<IntOffset>(durationMillis = 380, easing = FastOutSlowInEasing)
    val enter = slideInHorizontally(spec) { width -> if (forward) width else -width }
    val exit = slideOutHorizontally(spec) { width -> if (forward) -width else width }
    return ContentTransform(
        targetContentEnter = enter,
        initialContentExit = exit,
        sizeTransform = SizeTransform(clip = true),
    )
}

@Preview(name = "Welcome · Light", showBackground = true, widthDp = 390, heightDp = 844)
@Composable
private fun OnboardingWelcomeLightPreview() {
    BicoccaTheme(dark = false) {
        ProvideHapticManager(enabled = false) {
            OnboardingContent(
                state = OnboardingUiState(stepIndex = 0),
                morphWordmark = false,
                applySystemBarPadding = false,
                onClose = null,
                callbacks = OnboardingCallbacks(),
            )
        }
    }
}

@Preview(
    name = "Account Protection · Dark",
    showBackground = true,
    widthDp = 390,
    heightDp = 844,
    uiMode = Configuration.UI_MODE_NIGHT_YES,
    backgroundColor = PreviewBgDark,
)
@Composable
private fun OnboardingProtectionDarkPreview() {
    BicoccaTheme(dark = true) {
        ProvideHapticManager(enabled = false) {
            OnboardingContent(
                state = OnboardingUiState(
                    stepIndex = 2,
                    emailInput = "m.rossi",
                    protectionStage = ProtectionStage.AskTimeout,
                ),
                morphWordmark = false,
                applySystemBarPadding = false,
                onClose = null,
                callbacks = OnboardingCallbacks(),
            )
        }
    }
}

@Preview(name = "Review · Light", showBackground = true, widthDp = 390, heightDp = 844)
@Composable
private fun OnboardingReviewLightPreview() {
    BicoccaTheme(dark = false) {
        ProvideHapticManager(enabled = false) {
            OnboardingContent(
                state = OnboardingUiState(
                    stepIndex = 7,
                    emailInput = "m.rossi",
                    protection = AccountProtectionDraft(lockEnabled = true, timeoutMinutes = 5, secureScreen = true),
                    esse3State = ServiceConnectionState.Connected,
                    elearningState = ServiceConnectionState.Connected,
                ),
                morphWordmark = false,
                applySystemBarPadding = false,
                onClose = null,
                callbacks = OnboardingCallbacks(),
            )
        }
    }
}
