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
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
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
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.LocalViewModelStoreOwner
import it.attendance100.mybicocca.core.os.ProvideHapticManager
import it.attendance100.mybicocca.core.os.launchCustomTab
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.ui.component.modal.ModalSheetController
import it.attendance100.mybicocca.ui.screen.onboarding.component.AccountProtectionStepPage
import it.attendance100.mybicocca.ui.screen.onboarding.component.AffluencesLoginModalSheet
import it.attendance100.mybicocca.ui.screen.onboarding.component.AffluencesStepCopy
import it.attendance100.mybicocca.ui.screen.onboarding.component.CompleteStepPage
import it.attendance100.mybicocca.ui.screen.onboarding.component.ElearningStepCopy
import it.attendance100.mybicocca.ui.screen.onboarding.component.Esse3LoginModalSheet
import it.attendance100.mybicocca.ui.screen.onboarding.component.Esse3StepCopy
import it.attendance100.mybicocca.ui.screen.onboarding.component.MensaLoginModalSheet
import it.attendance100.mybicocca.ui.screen.onboarding.component.MensaStepCopy
import it.attendance100.mybicocca.ui.screen.onboarding.component.OnboardingBottomActionDock
import it.attendance100.mybicocca.ui.screen.onboarding.component.OnboardingFullPhoneVideo
import it.attendance100.mybicocca.ui.screen.onboarding.component.OnboardingHeroCard
import it.attendance100.mybicocca.ui.screen.onboarding.component.OnboardingHeroVideoContent
import it.attendance100.mybicocca.ui.screen.onboarding.component.OnboardingTopBar
import it.attendance100.mybicocca.ui.screen.onboarding.component.OnboardingUnifiedStepLayout
import it.attendance100.mybicocca.ui.screen.onboarding.component.OptionalServicesStepBody
import it.attendance100.mybicocca.ui.screen.onboarding.component.PhoneZoomToAppOverlay
import it.attendance100.mybicocca.ui.screen.onboarding.component.ServiceIconHero
import it.attendance100.mybicocca.ui.screen.onboarding.component.StepBottomActions
import it.attendance100.mybicocca.ui.screen.onboarding.component.WelcomeStepCopy
import it.attendance100.mybicocca.ui.screen.onboarding.component.previewAspectRatio
import it.attendance100.mybicocca.ui.screen.onboarding.component.previewVideoRes
import it.attendance100.mybicocca.ui.theme.BicoccaTheme
import it.attendance100.mybicocca.ui.theme.LocalDarkTheme
import it.attendance100.mybicocca.ui.theme.PreviewBgDark
import kotlinx.coroutines.launch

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

    BackHandler(enabled = !state.hasInFlightWork) {
        if (state.canGoBack) {
            viewModel.previousStep()
        } else {
            onCancel()
        }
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
    val onEsse3PasswordChange: (String) -> Unit = {},
    val onConnectEsse3: () -> Unit = {},
    val onLaunchElearning: () -> Unit = {},
    val onAffluencesEmailChange: (String) -> Unit = {},
    val onSendAffluences: () -> Unit = {},
    val onVerifyAffluences: () -> Unit = {},
    val onSkipAffluences: () -> Unit = {},
    val onMensaEmailChange: (String) -> Unit = {},
    val onMensaPasswordChange: (String) -> Unit = {},
    val onConnectMensa: () -> Unit = {},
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
    onAffluencesEmailChange = ::setAffluencesEmail,
    onSendAffluences = ::sendAffluencesVerification,
    onVerifyAffluences = ::verifyAffluencesLink,
    onSkipAffluences = ::skipAffluences,
    onMensaEmailChange = ::setMensaEmail,
    onMensaPasswordChange = ::setMensaPassword,
    onConnectMensa = ::connectMensa,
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
    morphWordmark: Boolean,
    applySystemBarPadding: Boolean,
    onClose: (() -> Unit)?,
    callbacks: OnboardingCallbacks,
    modifier: Modifier = Modifier,
) {
    val dark = LocalDarkTheme.current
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

    var rootCoords by remember { mutableStateOf<LayoutCoordinates?>(null) }
    var completePhoneCoords by remember { mutableStateOf<LayoutCoordinates?>(null) }
    var zoomStartBounds by remember { mutableStateOf<Rect?>(null) }
    var zoomRootSize by remember { mutableStateOf(IntSize.Zero) }
    var zoomingToApp by remember { mutableStateOf(false) }
    val zoomProgress = remember { Animatable(0f) }

    BackHandler(enabled = zoomingToApp) {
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
        if (!zoomingToApp && root != null && phone != null && root.isAttached && phone.isAttached) {
            zoomStartBounds = root.localBoundingBoxOf(phone, clipBounds = false)
            zoomRootSize = root.size
            zoomingToApp = true
            haptic.spring()
            scope.launch {
                zoomProgress.snapTo(0f)
                zoomProgress.animateTo(
                    targetValue = 1f,
                    animationSpec = tween(durationMillis = 620, easing = FastOutSlowInEasing),
                )
                callbacks.onFinish()
            }
        } else if (!zoomingToApp) {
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
                        state = state,
                        onStart = callbacks.onNext,
                        onOpenEsse3Modal = { showEsse3Modal = true },
                        onLaunchElearning = callbacks.onLaunchElearning,
                        onOpenAffluencesModal = { showAffluencesModal = true },
                        onSkipAffluences = callbacks.onSkipAffluences,
                        onOpenMensaModal = { showMensaModal = true },
                        onSkipMensa = callbacks.onSkipMensa,
                        onFinish = callbacks.onFinish,
                    )
                }

                when (currentStep) {
                    OnboardingStep.Welcome -> WelcomeStepPage(
                        videoRes = if (showTourMedia) currentStep.previewVideoRes(dark) else null,
                        aspectRatio = currentStep.previewAspectRatio(),
                        morphWordmark = morphWordmark,
                        applySystemBarPadding = applySystemBarPadding,
                        bottomActions = bottomActions,
                    )

                    OnboardingStep.Esse3 -> {
                        val videoRes = if (showTourMedia) currentStep.previewVideoRes(dark) else null
                        OnboardingUnifiedStepLayout(
                            applySystemBarPadding = applySystemBarPadding,
                            hero = {
                                if (videoRes != null) {
                                    OnboardingHeroVideoContent(
                                        videoRes = videoRes,
                                        aspectRatio = currentStep.previewAspectRatio(),
                                    )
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
                    }

                    OnboardingStep.Elearning -> {
                        val videoRes = if (showTourMedia) currentStep.previewVideoRes(dark) else null
                        OnboardingUnifiedStepLayout(
                            applySystemBarPadding = applySystemBarPadding,
                            hero = {
                                if (videoRes != null) {
                                    OnboardingHeroVideoContent(
                                        videoRes = videoRes,
                                        aspectRatio = currentStep.previewAspectRatio(),
                                    )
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
                    }

                    OnboardingStep.Affluences -> {
                        val videoRes = if (showTourMedia) currentStep.previewVideoRes(dark) else null
                        OnboardingUnifiedStepLayout(
                            applySystemBarPadding = applySystemBarPadding,
                            hero = {
                                if (videoRes != null) {
                                    OnboardingHeroVideoContent(
                                        videoRes = videoRes,
                                        aspectRatio = currentStep.previewAspectRatio(),
                                    )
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
                    }

                    OnboardingStep.Mensa -> {
                        val videoRes = if (showTourMedia) currentStep.previewVideoRes(dark) else null
                        OnboardingUnifiedStepLayout(
                            applySystemBarPadding = applySystemBarPadding,
                            hero = {
                                if (videoRes != null) {
                                    OnboardingHeroVideoContent(
                                        videoRes = videoRes,
                                        aspectRatio = currentStep.previewAspectRatio(),
                                    )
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
                    }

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
                        state = state,
                        applySystemBarPadding = applySystemBarPadding,
                        hideInlinePhone = zoomingToApp,
                        onPhonePositioned = { completePhoneCoords = it },
                        onOkay = startPhoneZoomToApp,
                    )

                    OnboardingStep.OptionalServices -> ScrollableStepPage(
                        applySystemBarPadding = applySystemBarPadding,
                        body = {
                            OptionalServicesStepBody(
                                state = state,
                                onSendAffluences = callbacks.onSendAffluences,
                                onVerifyAffluences = callbacks.onVerifyAffluences,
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
                state = state,
                phoneBoundsInRoot = bounds,
                rootSize = zoomRootSize,
                zoomProgress = zoomProgress.value,
            )
        }
    }

    if (showEsse3Modal) {
        Esse3LoginModalSheet(
            emailInput = state.emailInput,
            emailError = state.emailError,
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
            email = state.effectiveAffluencesEmail,
            connectionState = state.affluencesState,
            controller = affluencesSheetController,
            onEmailChange = callbacks.onAffluencesEmailChange,
            onSendVerification = callbacks.onSendAffluences,
            onVerifyLink = callbacks.onVerifyAffluences,
            onDismiss = { showAffluencesModal = false },
        )
    }

    if (showMensaModal) {
        MensaLoginModalSheet(
            email = state.effectiveMensaEmail,
            password = state.mensaPassword,
            connectionState = state.mensaState,
            controller = mensaSheetController,
            onEmailChange = callbacks.onMensaEmailChange,
            onPasswordChange = callbacks.onMensaPasswordChange,
            onConnect = callbacks.onConnectMensa,
            onDismiss = { showMensaModal = false },
        )
    }
}

@Composable
private fun WelcomeStepPage(
    videoRes: Int?,
    aspectRatio: Float,
    morphWordmark: Boolean,
    applySystemBarPadding: Boolean,
    bottomActions: @Composable ColumnScope.() -> Unit,
) {
    BoxWithConstraints(modifier = Modifier.fillMaxSize()) {
        if (maxWidth >= 600.dp && videoRes != null) {
            Row(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(horizontal = 28.dp, vertical = 10.dp),
                horizontalArrangement = Arrangement.spacedBy(28.dp),
            ) {
                OnboardingHeroCard(
                    modifier = Modifier
                        .weight(0.48f)
                        .fillMaxHeight()
                        .then(if (applySystemBarPadding) Modifier.navigationBarsPadding() else Modifier)
                        .padding(bottom = 12.dp),
                ) {
                    OnboardingHeroVideoContent(
                        videoRes = videoRes,
                        aspectRatio = aspectRatio,
                    )
                }
                Column(
                    modifier = Modifier
                        .weight(0.52f)
                        .fillMaxHeight(),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Box(
                        modifier = Modifier
                            .weight(1f)
                            .fillMaxWidth()
                            .verticalScroll(rememberScrollState()),
                        contentAlignment = Alignment.CenterStart,
                    ) {
                        WelcomeStepCopy(
                            morphWordmark = morphWordmark,
                            centered = false,
                            modifier = Modifier.widthIn(max = 420.dp),
                        )
                    }
                    OnboardingBottomActionDock(
                        applySystemBarPadding = applySystemBarPadding,
                        modifier = Modifier.widthIn(max = 440.dp),
                        content = bottomActions,
                    )
                }
            }
        } else {
            Column(
                modifier = Modifier.fillMaxSize(),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Column(
                    modifier = Modifier
                        .weight(1f)
                        .fillMaxWidth()
                        .padding(horizontal = 24.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    if (videoRes != null) {
                        Box(
                            modifier = Modifier
                                .weight(1f)
                                .fillMaxWidth(),
                            contentAlignment = Alignment.Center,
                        ) {
                            OnboardingFullPhoneVideo(
                                videoRes = videoRes,
                                aspectRatio = aspectRatio,
                                modifier = Modifier.fillMaxHeight(0.95f),
                            )
                        }
                        Spacer(Modifier.height(20.dp))
                    } else {
                        Spacer(Modifier.weight(1f))
                    }
                    WelcomeStepCopy(
                        morphWordmark = morphWordmark,
                        centered = true,
                        modifier = Modifier.widthIn(max = 420.dp),
                    )
                    Spacer(Modifier.height(8.dp))
                }

                OnboardingBottomActionDock(
                    applySystemBarPadding = applySystemBarPadding,
                    modifier = Modifier.widthIn(max = 460.dp),
                    content = bottomActions,
                )
            }
        }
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

@Preview(name = "Timeout · Light", showBackground = true, widthDp = 390, heightDp = 844)
@Composable
private fun OnboardingTimeoutLightPreview() {
    BicoccaTheme(dark = false) {
        ProvideHapticManager(enabled = false) {
            OnboardingContent(
                state = OnboardingUiState(
                    stepIndex = 5,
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

@Preview(
    name = "Complete · Dark",
    showBackground = true,
    widthDp = 390,
    heightDp = 844,
    uiMode = Configuration.UI_MODE_NIGHT_YES,
    backgroundColor = PreviewBgDark,
)
@Composable
private fun OnboardingCompleteDarkPreview() {
    BicoccaTheme(dark = true) {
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
                morphWordmark = false,
                applySystemBarPadding = false,
                onClose = null,
                callbacks = OnboardingCallbacks(),
            )
        }
    }
}
