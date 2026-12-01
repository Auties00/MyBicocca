package it.attendance100.mybicocca.ui.screen.onboarding

import android.content.Context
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
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalAutofillManager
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
import it.attendance100.mybicocca.domain.model.account.SignInFailure
import it.attendance100.mybicocca.domain.repository.MensaInvalidCredentialsException
import it.attendance100.mybicocca.domain.repository.MensaServerMessageException
import it.attendance100.mybicocca.ui.component.feedback.AppSnackbarController
import it.attendance100.mybicocca.ui.component.feedback.AppSnackbarHost
import it.attendance100.mybicocca.ui.component.feedback.rememberAppSnackbarController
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
import it.attendance100.mybicocca.ui.screen.onboarding.component.OnboardingBottomActionDock
import it.attendance100.mybicocca.ui.screen.onboarding.component.OnboardingTopBar
import it.attendance100.mybicocca.ui.screen.onboarding.component.OnboardingUnifiedStepLayout
import it.attendance100.mybicocca.ui.screen.onboarding.component.OptionalServicesStepBody
import it.attendance100.mybicocca.ui.screen.onboarding.component.PhoneZoomToAppOverlay
import it.attendance100.mybicocca.ui.screen.onboarding.component.ServiceIconHero
import it.attendance100.mybicocca.ui.screen.onboarding.component.StepBottomActions
import it.attendance100.mybicocca.ui.screen.onboarding.component.WelcomePreviewScene
import it.attendance100.mybicocca.ui.screen.onboarding.component.WelcomeStepCopy
import it.attendance100.mybicocca.ui.screen.onboarding.component.toEsse3StringRes
import it.attendance100.mybicocca.ui.theme.BicoccaTheme
import it.attendance100.mybicocca.ui.theme.LocalIsOnline
import it.attendance100.mybicocca.ui.theme.PreviewBgDark
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.emptyFlow
import kotlinx.coroutines.launch

@Composable
fun OnboardingScreen(
    onFinished: (account: Account, requiresCareerPick: Boolean) -> Unit,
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
    val autofillManager = LocalAutofillManager.current
    val toolbarColor = MaterialTheme.colorScheme.surface.toArgb()
    val errorEvents = remember { MutableSharedFlow<OnboardingError>(extraBufferCapacity = 4) }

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
                OnboardingEvent.Esse3SignedIn -> autofillManager?.commit()
                is OnboardingEvent.Completed -> onFinished(event.account, event.requiresCareerPick)
                is OnboardingEvent.ShowError -> errorEvents.tryEmit(event.error)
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
        errorEvents = errorEvents,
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
    val autofillManager = LocalAutofillManager.current
    val toolbarColor = MaterialTheme.colorScheme.surface.toArgb()
    val errorEvents = remember { MutableSharedFlow<OnboardingError>(extraBufferCapacity = 4) }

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
                OnboardingEvent.Esse3SignedIn -> autofillManager?.commit()
                is OnboardingEvent.Completed -> onFinished(event.account, event.requiresCareerPick)
                is OnboardingEvent.ShowError -> errorEvents.tryEmit(event.error)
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
        errorEvents = errorEvents,
        modifier = modifier,
    )
}

internal class OnboardingCallbacks(
    val onBack: () -> Unit = {},
    val onNext: () -> Unit = {},
    val onEmailChange: (String) -> Unit = {},
    val onEsse3PasswordChange: (String) -> Unit = {},
    val onConnectEsse3: () -> Unit = {},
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
    val onFinish: () -> Unit = {},
)

private fun OnboardingViewModel.toCallbacks(): OnboardingCallbacks = OnboardingCallbacks(
    onBack = ::previousStep,
    onNext = ::nextStep,
    onEmailChange = ::setEmail,
    onEsse3PasswordChange = ::setEsse3Password,
    onConnectEsse3 = ::connectEsse3,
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
    errorEvents: Flow<OnboardingError> = emptyFlow(),
) {
    val context = LocalContext.current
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

    val screenSnackbarController = rememberAppSnackbarController()
    val affluencesSnackbarController = rememberAppSnackbarController()
    val mensaSnackbarController = rememberAppSnackbarController()

    var rootCoords by remember { mutableStateOf<LayoutCoordinates?>(null) }
    var completePhoneCoords by remember { mutableStateOf<LayoutCoordinates?>(null) }
    var completePreviewDayIndex by remember { mutableIntStateOf(0) }
    var zoomStartBounds by remember { mutableStateOf<Rect?>(null) }
    var zoomRootSize by remember { mutableStateOf(IntSize.Zero) }
    var zoomingToApp by remember { mutableStateOf(false) }
    val zoomProgress = remember { Animatable(0f) }

    LaunchedEffect(errorEvents) {
        errorEvents.collect { error ->
            if (error is OnboardingError.CommitFailed && zoomingToApp) {
                zoomingToApp = false
                zoomProgress.snapTo(0f)
                zoomStartBounds = null
            }
            val targetController = when (error) {
                is OnboardingError.AffluencesSendFailed,
                is OnboardingError.AffluencesVerifyFailed,
                -> if (showAffluencesModal) affluencesSnackbarController else screenSnackbarController

                is OnboardingError.MensaLoginFailed ->
                    if (showMensaModal) mensaSnackbarController else screenSnackbarController

                else -> screenSnackbarController
            }
            targetController.showOnboardingError(context, error)
        }
    }

    BackHandler(enabled = zoomingToApp && !state.committing) {
        scope.launch {
            zoomProgress.animateTo(0f, tween(340, easing = FastOutSlowInEasing))
            zoomingToApp = false
            zoomStartBounds = null
        }
    }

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

    val startPhoneZoomToApp: () -> Unit = {
        val root = rootCoords
        val phone = completePhoneCoords
        if (!zoomingToApp && !state.committing && root != null && phone != null && root.isAttached && phone.isAttached) {
            zoomStartBounds = root.localBoundingBoxOf(phone, clipBounds = false)
            zoomRootSize = root.size
            zoomingToApp = true
            haptic.spring()
            scope.launch {
                zoomProgress.snapTo(0f)
                zoomProgress.animateTo(
                    targetValue = 1f,
                    animationSpec = tween(durationMillis = 680, easing = FastOutSlowInEasing),
                )
                callbacks.onFinish()
            }
        } else if (!zoomingToApp && !state.committing) {
            callbacks.onFinish()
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
                        forward = state.protectionStageForward,
                        applySystemBarPadding = applySystemBarPadding,
                        onEnableLock = callbacks.onEnableProtection,
                        onSkipLock = callbacks.onSkipProtection,
                        onSelectTimeout = callbacks.onSelectProtectionTimeout,
                        onConfirmTimeout = callbacks.onConfirmProtectionTimeout,
                        onCompletePrivateScreen = callbacks.onCompleteProtection,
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

        AppSnackbarHost(
            controller = screenSnackbarController,
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .then(if (applySystemBarPadding) Modifier.navigationBarsPadding() else Modifier)
                .padding(bottom = 84.dp),
        )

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
            controller = esse3SheetController,
            onEmailChange = callbacks.onEmailChange,
            onPasswordChange = callbacks.onEsse3PasswordChange,
            onConnect = callbacks.onConnectEsse3,
            onDismiss = { showEsse3Modal = false },
        )
    }

    if (showAffluencesModal) {
        AffluencesLoginModalSheet(
            email = state.normalizedEmail,
            phase = state.affluencesPhase,
            feedback = state.affluencesFeedback,
            snackbarController = affluencesSnackbarController,
            controller = affluencesSheetController,
            onSendVerification = callbacks.onSendAffluences,
            onVerifyLink = callbacks.onVerifyAffluences,
            onDismissFeedback = callbacks.onDismissAffluencesFeedback,
            onResume = callbacks.onCheckAffluencesSilently,
            onDismiss = {
                showAffluencesModal = false
                callbacks.onDismissAffluencesFeedback()
            },
        )
    }

    if (showMensaModal) {
        MensaLoginModalSheet(
            initialEmail = state.effectiveMensaEmail,
            connectionState = state.mensaState,
            snackbarController = mensaSnackbarController,
            controller = mensaSheetController,
            onLogin = callbacks.onLoginMensa,
            onDismiss = { showMensaModal = false },
        )
    }
}

private suspend fun AppSnackbarController.showOnboardingError(
    context: Context,
    error: OnboardingError,
) {
    when (error) {
        is OnboardingError.ElearningFailed -> {
            val res = when (error.reason) {
                SignInFailure.BadCredentials -> R.string.onboarding_elearning_error_invalid
                SignInFailure.NoConnection -> R.string.auth_error_no_connection
                SignInFailure.AlreadySignedIn -> R.string.auth_error_already_signed_in
                SignInFailure.Unknown -> R.string.auth_error_unknown
            }
            showError(context.getString(res))
        }

        OnboardingError.ElearningBrowserUnavailable ->
            showError(context.getString(R.string.onboarding_elearning_browser_error))

        is OnboardingError.AffluencesSendFailed ->
            showError(context.getString(R.string.library_send_failed), error.cause)

        is OnboardingError.AffluencesVerifyFailed ->
            showError(context.getString(R.string.library_login_failed), error.cause)

        OnboardingError.AffluencesLinkNotOpened ->
            showError(context.getString(R.string.library_link_not_opened))

        is OnboardingError.MensaLoginFailed -> when (val cause = error.cause) {
            is MensaInvalidCredentialsException ->
                showError(context.getString(R.string.auth_error_bad_credentials))

            is MensaServerMessageException ->
                showError(cause.serverMessage)

            else ->
                showError(context.getString(R.string.mensa_login_failed), cause)
        }

        is OnboardingError.CommitFailed ->
            showError(context.getString(error.reason.toEsse3StringRes()))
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
