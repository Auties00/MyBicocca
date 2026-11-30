package it.attendance100.mybicocca.ui.screen.onboarding

import android.content.res.Configuration
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.ContentTransform
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.MotionScheme
import androidx.compose.material3.Scaffold
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.LocalViewModelStoreOwner
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.os.ProvideHapticManager
import it.attendance100.mybicocca.core.os.launchCustomTab
import it.attendance100.mybicocca.ui.screen.onboarding.component.AccountSetupShowcase
import it.attendance100.mybicocca.ui.screen.onboarding.component.AccountSetupStepForm
import it.attendance100.mybicocca.ui.screen.onboarding.component.AffluencesShowcase
import it.attendance100.mybicocca.ui.screen.onboarding.component.AffluencesStepForm
import it.attendance100.mybicocca.ui.screen.onboarding.component.CompleteStepForm
import it.attendance100.mybicocca.ui.screen.onboarding.component.CompletionShowcase
import it.attendance100.mybicocca.ui.screen.onboarding.component.ElearningShowcase
import it.attendance100.mybicocca.ui.screen.onboarding.component.ElearningStepForm
import it.attendance100.mybicocca.ui.screen.onboarding.component.Esse3Showcase
import it.attendance100.mybicocca.ui.screen.onboarding.component.Esse3StepForm
import it.attendance100.mybicocca.ui.screen.onboarding.component.MensaShowcase
import it.attendance100.mybicocca.ui.screen.onboarding.component.MensaStepForm
import it.attendance100.mybicocca.ui.screen.onboarding.component.OnboardingTopBar
import it.attendance100.mybicocca.ui.screen.onboarding.component.OptionalServicesStepForm
import it.attendance100.mybicocca.ui.screen.onboarding.component.WelcomeHeroShowcase
import it.attendance100.mybicocca.ui.screen.onboarding.component.WelcomeStepForm
import it.attendance100.mybicocca.ui.theme.BicoccaTheme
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

    Scaffold(
        modifier = modifier.fillMaxSize(),
        containerColor = MaterialTheme.colorScheme.surface,
    ) { scaffoldPadding ->
        OnboardingContent(
            state = state,
            morphWordmark = true,
            onClose = null,
            callbacks = viewModel.toCallbacks(),
            modifier = Modifier
                .fillMaxSize()
                .padding(scaffoldPadding),
        )
    }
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
        onClose = { if (!state.hasInFlightWork) onCancel() },
        callbacks = viewModel.toCallbacks(),
        modifier = modifier
            .statusBarsPadding()
            .navigationBarsPadding(),
    )
}

internal class OnboardingCallbacks(
    val onBack: () -> Unit = {},
    val onNext: () -> Unit = {},
    val onEmailChange: (String) -> Unit = {},
    val onAppendCampusDomain: () -> Unit = {},
    val onProtectionEnabledChange: (Boolean) -> Unit = {},
    val onProtectionTimeoutChange: (Int) -> Unit = {},
    val onSecureScreenChange: (Boolean) -> Unit = {},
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
    onAppendCampusDomain = ::appendCampusDomain,
    onProtectionEnabledChange = ::setProtectionEnabled,
    onProtectionTimeoutChange = ::setProtectionTimeout,
    onSecureScreenChange = ::setSecureScreen,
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

@Composable
internal fun OnboardingContent(
    state: OnboardingUiState,
    morphWordmark: Boolean,
    onClose: (() -> Unit)?,
    callbacks: OnboardingCallbacks,
    modifier: Modifier = Modifier,
) {
    val motion = MaterialTheme.motionScheme
    val step = state.currentStep
    val showTourShowcase = state.mode == OnboardingMode.FirstLaunch
    val topBarSkipAction: (() -> Unit)? = when (step) {
        OnboardingStep.Affluences if state.affluencesState != ServiceConnectionState.Connected ->
            callbacks.onSkipAffluences
        OnboardingStep.Mensa if state.mensaState != ServiceConnectionState.Connected ->
            callbacks.onSkipMensa
        else -> null
    }

    Column(
        modifier = modifier
            .fillMaxSize()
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
                skipLabel = if (topBarSkipAction != null) stringResource(R.string.onboarding_skip) else null,
                onSkip = topBarSkipAction,
                modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp),
            )
        }

        BoxWithConstraints(
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth(),
        ) {
            val expanded = maxWidth >= 600.dp && showTourShowcase

            AnimatedContent(
                targetState = step,
                transitionSpec = { stepTransition(forward = state.navigatingForward, motion = motion) },
                contentKey = { it },
                label = "onboarding_step",
                modifier = Modifier.fillMaxSize(),
            ) { currentStep ->
                if (expanded) {
                    Row(
                        modifier = Modifier
                            .fillMaxSize()
                            .padding(horizontal = 32.dp, vertical = 16.dp),
                        horizontalArrangement = Arrangement.spacedBy(32.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Box(
                            modifier = Modifier
                                .weight(1f)
                                .fillMaxHeight(),
                            contentAlignment = Alignment.Center,
                        ) {
                            StepShowcase(
                                step = currentStep,
                                state = state,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .widthIn(max = 420.dp),
                            )
                        }
                        Box(
                            modifier = Modifier
                                .weight(1f)
                                .fillMaxHeight()
                                .verticalScroll(rememberScrollState())
                                .imePadding(),
                            contentAlignment = Alignment.Center,
                        ) {
                            StepForm(
                                step = currentStep,
                                state = state,
                                morphWordmark = morphWordmark,
                                callbacks = callbacks,
                                modifier = Modifier.widthIn(max = 440.dp),
                            )
                        }
                    }
                } else {
                    Column(
                        modifier = Modifier
                            .fillMaxSize()
                            .verticalScroll(rememberScrollState())
                            .imePadding()
                            .padding(horizontal = 24.dp, vertical = 12.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(24.dp),
                    ) {
                        if (showTourShowcase) {
                            if (currentStep == OnboardingStep.Welcome) {
                                Spacer(Modifier.height(12.dp))
                            }
                            StepShowcase(
                                step = currentStep,
                                state = state,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .widthIn(max = 460.dp),
                            )
                        }
                        StepForm(
                            step = currentStep,
                            state = state,
                            morphWordmark = morphWordmark,
                            callbacks = callbacks,
                            modifier = Modifier
                                .fillMaxWidth()
                                .widthIn(max = 460.dp),
                        )
                        Spacer(Modifier.height(16.dp))
                    }
                }
            }
        }
    }
}

@Composable
private fun StepShowcase(
    step: OnboardingStep,
    state: OnboardingUiState,
    modifier: Modifier = Modifier,
) {
    when (step) {
        OnboardingStep.Welcome -> WelcomeHeroShowcase(modifier = modifier)
        OnboardingStep.AccountSetup -> AccountSetupShowcase(
            emailPreview = state.normalizedEmail,
            protectionEnabled = state.protection.lockEnabled,
            modifier = modifier,
        )
        OnboardingStep.Esse3 -> Esse3Showcase(modifier = modifier)
        OnboardingStep.Elearning -> ElearningShowcase(modifier = modifier)
        OnboardingStep.Affluences -> AffluencesShowcase(modifier = modifier)
        OnboardingStep.Mensa -> MensaShowcase(modifier = modifier)
        OnboardingStep.OptionalServices -> Unit
        OnboardingStep.Complete -> CompletionShowcase(modifier = modifier)
    }
}

@Composable
private fun StepForm(
    step: OnboardingStep,
    state: OnboardingUiState,
    morphWordmark: Boolean,
    callbacks: OnboardingCallbacks,
    modifier: Modifier = Modifier,
) {
    when (step) {
        OnboardingStep.Welcome -> WelcomeStepForm(
            morphWordmark = morphWordmark,
            onStart = callbacks.onNext,
            modifier = modifier,
        )
        OnboardingStep.AccountSetup -> AccountSetupStepForm(
            state = state,
            onEmailChange = callbacks.onEmailChange,
            onAppendCampusDomain = callbacks.onAppendCampusDomain,
            onProtectionEnabledChange = callbacks.onProtectionEnabledChange,
            onProtectionTimeoutChange = callbacks.onProtectionTimeoutChange,
            onSecureScreenChange = callbacks.onSecureScreenChange,
            onContinue = callbacks.onNext,
            modifier = modifier,
        )
        OnboardingStep.Esse3 -> Esse3StepForm(
            email = state.normalizedEmail,
            password = state.esse3Password,
            connectionState = state.esse3State,
            onPasswordChange = callbacks.onEsse3PasswordChange,
            onConnect = callbacks.onConnectEsse3,
            onContinue = callbacks.onNext,
            modifier = modifier,
        )
        OnboardingStep.Elearning -> ElearningStepForm(
            connectionState = state.elearningState,
            onLaunchBrowserLogin = callbacks.onLaunchElearning,
            onContinue = callbacks.onNext,
            modifier = modifier,
        )
        OnboardingStep.Affluences -> AffluencesStepForm(
            email = state.normalizedEmail,
            connectionState = state.affluencesState,
            onSendVerification = callbacks.onSendAffluences,
            onVerifyLink = callbacks.onVerifyAffluences,
            onSkip = callbacks.onSkipAffluences,
            onContinue = callbacks.onNext,
            modifier = modifier,
        )
        OnboardingStep.Mensa -> MensaStepForm(
            email = state.effectiveMensaEmail,
            password = state.mensaPassword,
            connectionState = state.mensaState,
            onEmailChange = callbacks.onMensaEmailChange,
            onPasswordChange = callbacks.onMensaPasswordChange,
            onConnect = callbacks.onConnectMensa,
            onSkip = callbacks.onSkipMensa,
            onContinue = callbacks.onNext,
            modifier = modifier,
        )
        OnboardingStep.OptionalServices -> OptionalServicesStepForm(
            state = state,
            onSendAffluences = callbacks.onSendAffluences,
            onVerifyAffluences = callbacks.onVerifyAffluences,
            onMensaEmailChange = callbacks.onMensaEmailChange,
            onMensaPasswordChange = callbacks.onMensaPasswordChange,
            onConnectMensa = callbacks.onConnectMensa,
            onFinish = callbacks.onFinish,
            modifier = modifier,
        )
        OnboardingStep.Complete -> CompleteStepForm(
            state = state,
            onFinish = callbacks.onFinish,
            modifier = modifier,
        )
    }
}

private fun stepTransition(
    forward: Boolean,
    motion: MotionScheme,
): ContentTransform {
    val direction = if (forward) 1 else -1
    val enter = slideInHorizontally(motion.defaultSpatialSpec()) { width -> direction * width / 4 } +
        fadeIn(motion.defaultEffectsSpec())
    val exit = slideOutHorizontally(motion.defaultSpatialSpec()) { width -> -direction * width / 5 } +
        fadeOut(motion.fastEffectsSpec())
    return enter togetherWith exit
}

@Preview(name = "Welcome · Light", showBackground = true, widthDp = 390, heightDp = 844)
@Composable
private fun OnboardingWelcomeLightPreview() {
    BicoccaTheme(dark = false) {
        ProvideHapticManager(enabled = false) {
            OnboardingContent(
                state = OnboardingUiState(stepIndex = 0),
                morphWordmark = false,
                onClose = null,
                callbacks = OnboardingCallbacks(),
            )
        }
    }
}

@Preview(
    name = "Account Setup · Dark",
    showBackground = true,
    widthDp = 390,
    heightDp = 844,
    uiMode = Configuration.UI_MODE_NIGHT_YES,
    backgroundColor = PreviewBgDark,
)
@Composable
private fun OnboardingAccountDarkPreview() {
    BicoccaTheme(dark = true) {
        ProvideHapticManager(enabled = false) {
            OnboardingContent(
                state = OnboardingUiState(
                    stepIndex = 1,
                    emailInput = "m.rossi@campus.unimib.it",
                    protection = AccountProtectionDraft(lockEnabled = true, timeoutMinutes = 5, secureScreen = true),
                ),
                morphWordmark = false,
                onClose = null,
                callbacks = OnboardingCallbacks(),
            )
        }
    }
}

@Preview(name = "ESSE3 · Foldable", showBackground = true, widthDp = 760, heightDp = 640)
@Composable
private fun OnboardingEsse3FoldablePreview() {
    BicoccaTheme(dark = false) {
        ProvideHapticManager(enabled = false) {
            OnboardingContent(
                state = OnboardingUiState(
                    stepIndex = 2,
                    emailInput = "m.rossi@campus.unimib.it",
                ),
                morphWordmark = false,
                onClose = null,
                callbacks = OnboardingCallbacks(),
            )
        }
    }
}

@Preview(name = "E-Learning · Light", showBackground = true, widthDp = 390, heightDp = 844)
@Composable
private fun OnboardingElearningLightPreview() {
    BicoccaTheme(dark = false) {
        ProvideHapticManager(enabled = false) {
            OnboardingContent(
                state = OnboardingUiState(
                    stepIndex = 3,
                    emailInput = "m.rossi@campus.unimib.it",
                ),
                morphWordmark = false,
                onClose = null,
                callbacks = OnboardingCallbacks(),
            )
        }
    }
}

@Preview(name = "Add Account · Streamlined", showBackground = true, widthDp = 390, heightDp = 720)
@Composable
private fun AddAccountSheetPreview() {
    BicoccaTheme(dark = false) {
        ProvideHapticManager(enabled = false) {
            OnboardingContent(
                state = OnboardingUiState(
                    mode = OnboardingMode.AddAccount,
                    stepIndex = 3,
                    emailInput = "m.rossi@campus.unimib.it",
                    esse3State = ServiceConnectionState.Connected,
                    elearningState = ServiceConnectionState.Connected,
                ),
                morphWordmark = false,
                onClose = {},
                callbacks = OnboardingCallbacks(),
            )
        }
    }
}
