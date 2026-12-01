package it.attendance100.mybicocca.ui.screen.onboarding

import android.content.res.Configuration
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.ContentTransform
import androidx.compose.animation.SizeTransform
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.LocalLibrary
import androidx.compose.material.icons.outlined.PlayCircle
import androidx.compose.material.icons.outlined.Restaurant
import androidx.compose.material.icons.outlined.School
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.MaterialShapes
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.toShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.LocalViewModelStoreOwner
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.os.DeviceType
import it.attendance100.mybicocca.core.os.LocalDeviceType
import it.attendance100.mybicocca.core.os.ProvideHapticManager
import it.attendance100.mybicocca.core.os.launchCustomTab
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.domain.model.account.Account
import it.attendance100.mybicocca.ui.component.modal.ModalSheetController
import it.attendance100.mybicocca.ui.screen.onboarding.component.AccountProtectionStepPage
import it.attendance100.mybicocca.ui.screen.onboarding.component.AffluencesLoginModalSheet
import it.attendance100.mybicocca.ui.screen.onboarding.component.AffluencesPreviewScene
import it.attendance100.mybicocca.ui.screen.onboarding.component.AffluencesStepCopy
import it.attendance100.mybicocca.ui.screen.onboarding.component.CompleteStepPage
import it.attendance100.mybicocca.ui.screen.onboarding.component.ElearningPreviewScene
import it.attendance100.mybicocca.ui.screen.onboarding.component.ElearningStepCopy
import it.attendance100.mybicocca.ui.screen.onboarding.component.Esse3LoginModalSheet
import it.attendance100.mybicocca.ui.screen.onboarding.component.Esse3PreviewScene
import it.attendance100.mybicocca.ui.screen.onboarding.component.Esse3StepCopy
import it.attendance100.mybicocca.ui.screen.onboarding.component.MensaLoginModalSheet
import it.attendance100.mybicocca.ui.screen.onboarding.component.MensaPreviewScene
import it.attendance100.mybicocca.ui.screen.onboarding.component.MensaStepCopy
import it.attendance100.mybicocca.ui.screen.onboarding.component.NotificationsStepPage
import it.attendance100.mybicocca.ui.screen.onboarding.component.OnboardingBottomActionDock
import it.attendance100.mybicocca.ui.screen.onboarding.component.OnboardingErrorHome
import it.attendance100.mybicocca.ui.screen.onboarding.component.OnboardingErrorModalSheet
import it.attendance100.mybicocca.ui.screen.onboarding.component.OnboardingTopBar
import it.attendance100.mybicocca.ui.screen.onboarding.component.OnboardingUnifiedStepLayout
import it.attendance100.mybicocca.ui.screen.onboarding.component.OptionalServicesStepBody
import it.attendance100.mybicocca.ui.screen.onboarding.component.PhoneZoomToAppOverlay
import it.attendance100.mybicocca.ui.screen.onboarding.component.ServiceIconHero
import it.attendance100.mybicocca.ui.screen.onboarding.component.StepBottomActions
import it.attendance100.mybicocca.ui.screen.onboarding.component.ThemeStep
import it.attendance100.mybicocca.ui.screen.onboarding.component.WelcomePreviewScene
import it.attendance100.mybicocca.ui.screen.onboarding.component.WelcomeStepCopy
import it.attendance100.mybicocca.ui.screen.onboarding.component.home
import it.attendance100.mybicocca.ui.theme.BicoccaTheme
import it.attendance100.mybicocca.ui.theme.LocalIsOnline
import it.attendance100.mybicocca.ui.theme.PreviewBgDark
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch

@Composable
fun OnboardingScreen(
    onFinished: (account: Account, requiresCareerPick: Boolean) -> Unit,
    modifier: Modifier = Modifier,
    onHandoffStarted: () -> Unit = {},
    onHandoffCancelled: () -> Unit = {},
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
    // The committed account waits here until the hand-off animation lets the app in.
    var completion by remember { mutableStateOf<OnboardingEvent.Completed?>(null) }

    LaunchedEffect(viewModel) {
        viewModel.configure(OnboardingMode.FirstLaunch)
    }

    LaunchedEffect(viewModel) {
        viewModel.events.collect { event ->
            when (event) {
                is OnboardingEvent.OpenCustomTab -> {
                    if (!context.launchCustomTab(event.url, toolbarColor)) {
                        viewModel.onElearningBrowserUnavailable()
                    }
                }
                is OnboardingEvent.Completed -> completion = event
            }
        }
    }

    BackHandler(enabled = state.canGoBack && !state.hasInFlightWork) {
        viewModel.previousStep()
    }

    OnboardingContent(
        state = state,
        applySystemBarPadding = true,
        onClose = null,
        callbacks = viewModel.toCallbacks(),
        readyToEnter = completion != null,
        onEnterApp = { completion?.let { onFinished(it.account, it.requiresCareerPick) } },
        onHandoffStarted = onHandoffStarted,
        onHandoffCancelled = onHandoffCancelled,
        modifier = modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.surface),
    )
}

@Composable
fun AddAccountOnboardingSheet(
    onFinished: (account: Account, requiresCareerPick: Boolean) -> Unit,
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
                is OnboardingEvent.OpenCustomTab -> {
                    if (!context.launchCustomTab(event.url, toolbarColor)) {
                        viewModel.onElearningBrowserUnavailable()
                    }
                }
                is OnboardingEvent.Completed -> onFinished(event.account, event.requiresCareerPick)
            }
        }
    }

    BackHandler(enabled = !state.hasInFlightWork) {
        if (state.canGoBack) {
            viewModel.previousStep()
        } else {
            onCancel()
        }
    }

    OnboardingContent(
        state = state,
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
    val onEsse3PasswordChange: (String) -> Unit = {},
    val onConnectEsse3: () -> Unit = {},
    val onFinishEsse3SignIn: () -> Unit = {},
    val onDismissError: () -> Unit = {},
    val onRetryError: () -> Unit = {},
    val onLaunchElearning: () -> Unit = {},
    val onPrepareAffluences: () -> Unit = {},
    val onSendAffluences: () -> Unit = {},
    val onVerifyAffluences: () -> Unit = {},
    val onCheckAffluencesSilently: () -> Unit = {},
    val onDismissAffluencesFeedback: () -> Unit = {},
    val onSkipAffluences: () -> Unit = {},
    val onMensaEmailChange: (String) -> Unit = {},
    val onMensaPasswordChange: (String) -> Unit = {},
    val onConnectMensa: () -> Unit = {},
    val onLoginMensa: (String, String) -> Unit = { _, _ -> },
    val onSkipMensa: () -> Unit = {},
    val onEnableProtection: () -> Unit = {},
    val onSkipProtection: () -> Unit = {},
    val onSelectProtectionTimeout: (Int) -> Unit = {},
    val onConfirmProtectionTimeout: () -> Unit = {},
    val onCompleteProtection: (Boolean) -> Unit = {},
    val onFinishNotifications: () -> Unit = {},
    val onFinish: () -> Unit = {},
)

private fun OnboardingViewModel.toCallbacks(): OnboardingCallbacks = OnboardingCallbacks(
    onBack = ::previousStep,
    onNext = ::nextStep,
    onEmailChange = ::setEmail,
    onEsse3PasswordChange = ::setEsse3Password,
    onConnectEsse3 = ::connectEsse3,
    onFinishEsse3SignIn = ::finishEsse3SignIn,
    onDismissError = ::dismissError,
    onRetryError = ::retryError,
    onLaunchElearning = ::launchElearningBrowserLogin,
    onPrepareAffluences = ::prepareAffluencesModal,
    onSendAffluences = ::sendAffluencesVerification,
    onVerifyAffluences = ::verifyAffluencesLink,
    onCheckAffluencesSilently = ::checkAffluencesSilently,
    onDismissAffluencesFeedback = ::dismissAffluencesFeedback,
    onSkipAffluences = ::skipAffluences,
    onMensaEmailChange = ::setMensaEmail,
    onMensaPasswordChange = ::setMensaPassword,
    onConnectMensa = { connectMensa() },
    onLoginMensa = { email, password -> connectMensa(email, password) },
    onSkipMensa = ::skipMensa,
    onEnableProtection = ::enableProtection,
    onSkipProtection = ::skipProtection,
    onSelectProtectionTimeout = ::selectProtectionTimeout,
    onConfirmProtectionTimeout = ::confirmProtectionTimeout,
    onCompleteProtection = ::completeProtection,
    onFinishNotifications = ::finishNotificationsStep,
    onFinish = ::finishOnboarding,
)

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun OnboardingContent(
    state: OnboardingUiState,
    applySystemBarPadding: Boolean,
    onClose: (() -> Unit)?,
    callbacks: OnboardingCallbacks,
    modifier: Modifier = Modifier,
    readyToEnter: Boolean = false,
    onEnterApp: () -> Unit = {},
    onHandoffStarted: () -> Unit = {},
    onHandoffCancelled: () -> Unit = {},
) {
    val deviceType = LocalDeviceType.current
    val isOnline = LocalIsOnline.current
    val haptic = rememberHapticManager()
    val scope = rememberCoroutineScope()
    val step = state.currentStep
    val showTourMedia = state.mode == OnboardingMode.FirstLaunch

    var showEsse3Modal by rememberSaveable { mutableStateOf(false) }
    var showAffluencesModal by rememberSaveable { mutableStateOf(false) }
    var showMensaModal by rememberSaveable { mutableStateOf(false) }
    val esse3SheetController = remember { ModalSheetController() }
    val affluencesSheetController = remember { ModalSheetController() }
    val mensaSheetController = remember { ModalSheetController() }
    val errorSheetController = remember { ModalSheetController() }

    var rootCoords by remember { mutableStateOf<LayoutCoordinates?>(null) }
    var completePhoneCoords by remember { mutableStateOf<LayoutCoordinates?>(null) }
    var completePreviewDayIndex by remember { mutableIntStateOf(0) }
    var zoomStartBounds by remember { mutableStateOf<Rect?>(null) }
    var zoomRootSize by remember { mutableStateOf(IntSize.Zero) }
    var zoomingToApp by remember { mutableStateOf(false) }
    val zoomProgress = remember { Animatable(0f) }
    var handoffJob by remember { mutableStateOf<Job?>(null) }
    val latestReadyToEnter by rememberUpdatedState(readyToEnter)
    val latestOnEnterApp by rememberUpdatedState(onEnterApp)

    LaunchedEffect(state.error) {
        if (state.error is OnboardingError.CommitFailed) {
            handoffJob?.cancel()
            handoffJob = null
            onHandoffCancelled()
            if (zoomingToApp) {
                zoomingToApp = false
                zoomProgress.snapTo(0f)
                zoomStartBounds = null
            }
        }
    }

    // An error shows inside the sheet it came from; otherwise it gets a sheet of its own.
    val errorHomeOpen = when (state.error?.home) {
        OnboardingErrorHome.Esse3 -> showEsse3Modal
        OnboardingErrorHome.Affluences -> showAffluencesModal
        OnboardingErrorHome.Mensa -> showMensaModal
        OnboardingErrorHome.None, null -> false
    }
    val standaloneError = state.error.takeUnless { errorHomeOpen }
    val skipAffluencesFromError: () -> Unit = {
        callbacks.onDismissError()
        showAffluencesModal = false
        callbacks.onSkipAffluences()
    }

    // A retried save, finished from the error sheet, enters without replaying the hand-off.
    LaunchedEffect(readyToEnter) {
        if (readyToEnter && handoffJob == null) onEnterApp()
    }

    // The account is being saved under the hand-off, so back has nothing to undo.
    BackHandler(enabled = handoffJob != null) {}

    LaunchedEffect(step) {
        if (step != OnboardingStep.Esse3 && showEsse3Modal) {
            esse3SheetController.hide()
            showEsse3Modal = false
        }
        if (step != OnboardingStep.Affluences && showAffluencesModal) {
            affluencesSheetController.hide()
            showAffluencesModal = false
        }
        if (step != OnboardingStep.Mensa && showMensaModal) {
            mensaSheetController.hide()
            showMensaModal = false
        }
        if (step != OnboardingStep.Complete && zoomingToApp) {
            zoomingToApp = false
            zoomProgress.snapTo(0f)
        }
    }

    // Saves the account while the phone zooms into the wordmark, holds the wordmark a beat, then
    // lets the app in once the save is done; the wordmark then flies into the app bar.
    val startPhoneZoomToApp: () -> Unit = start@{
        if (handoffJob != null || state.committing) return@start
        val root = rootCoords
        val phone = completePhoneCoords
        val canZoom = root != null && phone != null && root.isAttached && phone.isAttached
        onHandoffStarted()
        callbacks.onFinish()
        handoffJob = scope.launch {
            if (canZoom) {
                zoomStartBounds = root.localBoundingBoxOf(phone, clipBounds = false)
                zoomRootSize = root.size
                zoomingToApp = true
                haptic.spring()
                zoomProgress.snapTo(0f)
                zoomProgress.animateTo(
                    targetValue = 1f,
                    animationSpec = tween(durationMillis = 680, easing = FastOutSlowInEasing),
                )
                delay(HANDOFF_HOLD_MS)
            }
            snapshotFlow { latestReadyToEnter }.first { it }
            latestOnEnterApp()
        }
    }

    val chromeAlpha = if (zoomingToApp) {
        (1f - (zoomProgress.value / 0.35f).coerceIn(0f, 1f))
    } else {
        1f
    }

    Box(
        modifier = modifier
            .fillMaxSize()
            .onGloballyPositioned { rootCoords = it }
            .testTag(OnboardingTestTags.ROOT),
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .then(if (applySystemBarPadding) Modifier.statusBarsPadding() else Modifier)
                .alpha(chromeAlpha),
        ) {
            OnboardingTopBar(
                visible = step != OnboardingStep.Welcome || onClose != null,
                canGoBack = state.canGoBack,
                enabled = !state.hasInFlightWork && !zoomingToApp,
                currentStepNumber = state.trackedStepNumber,
                totalSteps = state.trackedStepTotal,
                currentSegmentFill = state.currentSegmentFill,
                onBack = callbacks.onBack,
                onClose = onClose,
            )

            AnimatedContent(
                targetState = step,
                transitionSpec = { paperSlideTransition(forward = state.navigatingForward) },
                contentKey = { it },
                label = "onboarding_paper_sheet",
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth(),
            ) { currentStep ->
                val bottomActions: @Composable ColumnScope.() -> Unit = {
                    StepBottomActions(
                        step = currentStep,
                        elearningLoading = state.elearningState == ServiceConnectionState.Loading,
                        committing = state.committing,
                        isOnline = isOnline,
                        onStart = callbacks.onNext,
                        onOpenEsse3Modal = { showEsse3Modal = true },
                        onLaunchElearning = callbacks.onLaunchElearning,
                        onOpenAffluencesModal = {
                            callbacks.onPrepareAffluences()
                            showAffluencesModal = true
                        },
                        onSkipAffluences = callbacks.onSkipAffluences,
                        onOpenMensaModal = { showMensaModal = true },
                        onSkipMensa = callbacks.onSkipMensa,
                        onFinish = callbacks.onFinish,
                    )
                }

                when (currentStep) {
                    OnboardingStep.Welcome -> OnboardingUnifiedStepLayout(
                        applySystemBarPadding = applySystemBarPadding,
                        wideCopyAlignment = Alignment.Start,
                        hero = {
                            WelcomePreviewScene(deviceType = deviceType)
                        },
                        copy = {
                            WelcomeStepCopy(
                                centered = deviceType == DeviceType.Phone,
                            )
                        },
                        bottomActions = bottomActions,
                    )

                    OnboardingStep.Theme -> ThemeStep(
                        applySystemBarPadding = applySystemBarPadding,
                        onContinue = callbacks.onNext,
                    )

                    OnboardingStep.Esse3 -> OnboardingUnifiedStepLayout(
                        applySystemBarPadding = applySystemBarPadding,
                        hero = {
                            if (showTourMedia) {
                                Esse3PreviewScene(deviceType = deviceType)
                            } else {
                                ServiceIconHero(
                                    icon = Icons.Outlined.School,
                                    shape = MaterialShapes.Cookie9Sided.toShape(),
                                )
                            }
                        },
                        copy = {
                            Esse3StepCopy()
                        },
                        bottomActions = bottomActions,
                    )

                    OnboardingStep.Elearning -> OnboardingUnifiedStepLayout(
                        applySystemBarPadding = applySystemBarPadding,
                        hero = {
                            if (showTourMedia) {
                                ElearningPreviewScene(deviceType = deviceType)
                            } else {
                                ServiceIconHero(
                                    icon = Icons.Outlined.PlayCircle,
                                    shape = MaterialShapes.Clover4Leaf.toShape(),
                                )
                            }
                        },
                        copy = {
                            ElearningStepCopy()
                        },
                        bottomActions = bottomActions,
                    )

                    OnboardingStep.Affluences -> OnboardingUnifiedStepLayout(
                        applySystemBarPadding = applySystemBarPadding,
                        hero = {
                            if (showTourMedia) {
                                AffluencesPreviewScene(deviceType = deviceType)
                            } else {
                                ServiceIconHero(
                                    icon = Icons.Outlined.LocalLibrary,
                                    shape = MaterialShapes.SoftBurst.toShape(),
                                )
                            }
                        },
                        copy = {
                            AffluencesStepCopy()
                        },
                        bottomActions = bottomActions,
                    )

                    OnboardingStep.Mensa -> OnboardingUnifiedStepLayout(
                        applySystemBarPadding = applySystemBarPadding,
                        hero = {
                            if (showTourMedia) {
                                MensaPreviewScene(deviceType = deviceType)
                            } else {
                                ServiceIconHero(
                                    icon = Icons.Outlined.Restaurant,
                                    shape = MaterialShapes.Sunny.toShape(),
                                )
                            }
                        },
                        copy = {
                            MensaStepCopy()
                        },
                        bottomActions = bottomActions,
                    )

                    OnboardingStep.AccountProtection -> AccountProtectionStepPage(
                        draft = state.protection,
                        stage = state.protectionStage,
                        applySystemBarPadding = applySystemBarPadding,
                        onEnableLock = callbacks.onEnableProtection,
                        onSkipLock = callbacks.onSkipProtection,
                        onSelectTimeout = callbacks.onSelectProtectionTimeout,
                        onConfirmTimeout = callbacks.onConfirmProtectionTimeout,
                        onCompletePrivateScreen = callbacks.onCompleteProtection,
                    )

                    OnboardingStep.Notifications -> NotificationsStepPage(
                        applySystemBarPadding = applySystemBarPadding,
                        onDone = callbacks.onFinishNotifications,
                    )

                    OnboardingStep.Complete -> CompleteStepPage(
                        applySystemBarPadding = applySystemBarPadding,
                        hideInlinePhone = zoomingToApp,
                        onPhonePositioned = { completePhoneCoords = it },
                        onPreviewDayChanged = { completePreviewDayIndex = it },
                        onEnterApp = startPhoneZoomToApp,
                    )

                    OnboardingStep.OptionalServices -> ScrollableStepPage(
                        applySystemBarPadding = applySystemBarPadding,
                        body = {
                            OptionalServicesStepBody(
                                state = state,
                                onPrepareAffluences = callbacks.onPrepareAffluences,
                                onSendAffluences = callbacks.onSendAffluences,
                                onVerifyAffluences = callbacks.onVerifyAffluences,
                                onCheckAffluencesSilently = callbacks.onCheckAffluencesSilently,
                                onMensaEmailChange = callbacks.onMensaEmailChange,
                                onMensaPasswordChange = callbacks.onMensaPasswordChange,
                                onConnectMensa = callbacks.onConnectMensa,
                            )
                        },
                        bottomActions = bottomActions,
                    )
                }
            }
        }

        val bounds = zoomStartBounds
        if (zoomingToApp && bounds != null) {
            PhoneZoomToAppOverlay(
                phoneBoundsInRoot = bounds,
                rootSize = zoomRootSize,
                zoomProgress = zoomProgress.value,
                previewDayIndex = completePreviewDayIndex,
            )
        }
    }

    if (showEsse3Modal) {
        Esse3LoginModalSheet(
            emailInput = state.emailInput,
            emailError = state.emailError,
            esse3Error = state.esse3Error,
            credentialsRejected = state.esse3CredentialsRejected,
            password = state.esse3Password,
            connectionState = state.esse3State,
            awaitingSave = state.esse3AwaitingSave,
            error = state.error?.takeIf { it.home == OnboardingErrorHome.Esse3 },
            controller = esse3SheetController,
            onEmailChange = callbacks.onEmailChange,
            onPasswordChange = callbacks.onEsse3PasswordChange,
            onConnect = callbacks.onConnectEsse3,
            onSaveHandled = callbacks.onFinishEsse3SignIn,
            onDismissError = callbacks.onDismissError,
            onRetry = callbacks.onRetryError,
            onDismiss = {
                showEsse3Modal = false
                callbacks.onDismissError()
            },
        )
    }

    if (showAffluencesModal) {
        AffluencesLoginModalSheet(
            email = state.normalizedEmail,
            phase = state.affluencesPhase,
            feedback = state.affluencesFeedback,
            error = state.error?.takeIf { it.home == OnboardingErrorHome.Affluences },
            controller = affluencesSheetController,
            onSendVerification = callbacks.onSendAffluences,
            onVerifyLink = callbacks.onVerifyAffluences,
            onDismissFeedback = callbacks.onDismissAffluencesFeedback,
            onResume = callbacks.onCheckAffluencesSilently,
            onDismissError = callbacks.onDismissError,
            onRetry = callbacks.onRetryError,
            onSkip = skipAffluencesFromError,
            onDismiss = {
                showAffluencesModal = false
                callbacks.onDismissError()
                callbacks.onDismissAffluencesFeedback()
            },
        )
    }

    if (showMensaModal) {
        MensaLoginModalSheet(
            initialEmail = state.effectiveMensaEmail,
            connectionState = state.mensaState,
            error = state.error?.takeIf { it.home == OnboardingErrorHome.Mensa },
            controller = mensaSheetController,
            onLogin = callbacks.onLoginMensa,
            onDismissError = callbacks.onDismissError,
            onDismiss = {
                showMensaModal = false
                callbacks.onDismissError()
            },
        )
    }

    if (standaloneError != null) {
        OnboardingErrorModalSheet(
            error = standaloneError,
            controller = errorSheetController,
            onDismiss = callbacks.onDismissError,
            onRetry = callbacks.onRetryError,
            onSkip = skipAffluencesFromError.takeIf { state.currentStep == OnboardingStep.Affluences },
        )
    }
}

@Composable
private fun ScrollableStepPage(
    applySystemBarPadding: Boolean,
    body: @Composable () -> Unit,
    bottomActions: @Composable ColumnScope.() -> Unit,
) {
    Column(
        modifier = Modifier.fillMaxSize(),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Column(
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 24.dp, vertical = 8.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .widthIn(max = 460.dp),
            ) {
                body()
            }
            Spacer(Modifier.height(12.dp))
        }

        OnboardingBottomActionDock(
            applySystemBarPadding = applySystemBarPadding,
            modifier = Modifier.widthIn(max = 460.dp),
            content = bottomActions,
        )
    }
}

/** How long the wordmark holds after the zoom lands, before the app fades in. */
private const val HANDOFF_HOLD_MS = 1_000L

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
        CompositionLocalProvider(LocalDeviceType provides DeviceType.Phone) {
            ProvideHapticManager(enabled = false) {
                OnboardingContent(
                    state = OnboardingUiState(stepIndex = 0),
                    applySystemBarPadding = false,
                    onClose = null,
                    callbacks = OnboardingCallbacks(),
                )
            }
        }
    }
}

@Preview(
    name = "Complete · Dark · Foldable",
    showBackground = true,
    widthDp = 700,
    heightDp = 760,
    uiMode = Configuration.UI_MODE_NIGHT_YES,
    backgroundColor = PreviewBgDark,
)
@Composable
private fun OnboardingCompleteDarkFoldablePreview() {
    BicoccaTheme(dark = true) {
        CompositionLocalProvider(LocalDeviceType provides DeviceType.Foldable) {
            ProvideHapticManager(enabled = false) {
                OnboardingContent(
                    state = OnboardingUiState(
                        stepIndex = 6,
                        emailInput = "m.rossi",
                        esse3State = ServiceConnectionState.Connected,
                        elearningState = ServiceConnectionState.Connected,
                        affluencesState = ServiceConnectionState.Connected,
                        mensaState = ServiceConnectionState.Skipped,
                    ),
                    applySystemBarPadding = false,
                    onClose = null,
                    callbacks = OnboardingCallbacks(),
                )
            }
        }
    }
}
