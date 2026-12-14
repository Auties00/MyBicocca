package it.attendance100.mybicocca.ui.screen.onboarding

import android.content.res.Configuration
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.ContentTransform
import androidx.compose.animation.SizeTransform
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.layout.boundsInRoot
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.LocalViewModelStoreOwner
import it.attendance100.mybicocca.core.version.AppBuildInfo
import it.attendance100.mybicocca.core.os.DeviceType
import it.attendance100.mybicocca.core.os.LocalDeviceType
import it.attendance100.mybicocca.core.os.launchCustomTab
import it.attendance100.mybicocca.core.os.rememberBrowserSignIn
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.data.auth.ElearningAuthenticator
import it.attendance100.mybicocca.domain.model.account.Account
import it.attendance100.mybicocca.domain.model.account.SignInFailure
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.courseselection.CourseSearchResult
import it.attendance100.mybicocca.domain.model.courseselection.ElearningSpace
import it.attendance100.mybicocca.domain.model.courseselection.OfferedCourse
import it.attendance100.mybicocca.domain.model.courseselection.SplitChoice
import it.attendance100.mybicocca.ui.component.modal.ModalSheetController
import it.attendance100.mybicocca.ui.screen.onboarding.component.AccountProtectionStepPage
import it.attendance100.mybicocca.ui.screen.onboarding.component.AffluencesLoginModalSheet
import it.attendance100.mybicocca.ui.screen.onboarding.component.AffluencesStepPage
import it.attendance100.mybicocca.ui.screen.onboarding.component.CoffeecAppLoginModalSheet
import it.attendance100.mybicocca.ui.screen.onboarding.component.CoffeecAppNfcStepPage
import it.attendance100.mybicocca.ui.screen.onboarding.component.CoffeecAppStepPage
import it.attendance100.mybicocca.ui.screen.onboarding.component.CareerStepPage
import it.attendance100.mybicocca.ui.screen.onboarding.component.CompleteStepPage
import it.attendance100.mybicocca.ui.screen.onboarding.component.CoursesStepPage
import it.attendance100.mybicocca.ui.screen.onboarding.component.ElearningCoursesStepPage
import it.attendance100.mybicocca.ui.screen.onboarding.component.SharedCalendarsStepActions
import it.attendance100.mybicocca.ui.screen.onboarding.component.SharedCalendarsStepPage
import it.attendance100.mybicocca.ui.screen.onboarding.component.ElearningStepPage
import it.attendance100.mybicocca.ui.screen.onboarding.component.Esse3LoginModalSheet
import it.attendance100.mybicocca.ui.screen.onboarding.component.Esse3StepPage
import it.attendance100.mybicocca.ui.screen.onboarding.component.LocalOnboardingFloatMotion
import it.attendance100.mybicocca.ui.screen.onboarding.component.MensaLoginModalSheet
import it.attendance100.mybicocca.ui.screen.onboarding.component.MensaStepPage
import it.attendance100.mybicocca.ui.screen.onboarding.component.NotificationsStepPage
import it.attendance100.mybicocca.ui.screen.onboarding.component.OnboardingDoodlesBackdrop
import it.attendance100.mybicocca.ui.screen.onboarding.component.OnboardingErrorHome
import it.attendance100.mybicocca.ui.screen.onboarding.component.OnboardingErrorModalSheet
import it.attendance100.mybicocca.ui.screen.onboarding.component.OnboardingPreviewTheme
import it.attendance100.mybicocca.ui.screen.onboarding.component.OnboardingScreenPreviews
import it.attendance100.mybicocca.ui.screen.onboarding.component.OnboardingTopBar
import it.attendance100.mybicocca.ui.screen.onboarding.component.Phone3DWordmarkLandingOverlay
import it.attendance100.mybicocca.ui.screen.onboarding.component.LanguageStep
import it.attendance100.mybicocca.ui.screen.onboarding.component.ThemeStep
import it.attendance100.mybicocca.ui.screen.onboarding.component.WIDE_3D_HERO_WIDTH_FRACTION
import it.attendance100.mybicocca.ui.screen.onboarding.component.WelcomeStepPage
import it.attendance100.mybicocca.ui.screen.onboarding.component.WelcomeTourScreen
import it.attendance100.mybicocca.ui.screen.onboarding.component.CompletePreviewScreen
import it.attendance100.mybicocca.core.os.rememberReducedMotion
import it.attendance100.mybicocca.core.resources.R
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.ui.res.stringResource
import it.attendance100.mybicocca.ui.screen.onboarding.component.home
import it.attendance100.mybicocca.ui.screen.onboarding.component.phone3d.WelcomePhone3DHero
import it.attendance100.mybicocca.ui.screen.onboarding.component.previewStateAt
import it.attendance100.mybicocca.ui.screen.onboarding.component.rememberStandaloneOnboardingFloatMotion
import it.attendance100.mybicocca.ui.screen.onboarding.component.wideHeroSlot
import it.attendance100.mybicocca.ui.theme.LocalIsOnline
import it.attendance100.mybicocca.ui.theme.PreviewBgDark
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlin.time.Duration.Companion.milliseconds
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.unit.IntSize
import it.attendance100.mybicocca.ui.screen.onboarding.component.PhoneZoomToAppOverlay

/**
 * The onboarding, full screen, in either [mode]. The first launch ends by growing the Complete
 * mockup into the app. Adding an account plays that ending backwards on the way in: the screen
 * opens on the wordmark the app bar's one flew to, then shrinks it into the Welcome mockup once
 * [awaitEntered] returns (the app has faded out). Leaving from the Welcome page ([onCancel]) grows
 * that mockup back into the app, and the Complete page enters the app as on the first launch.
 */
@Composable
fun OnboardingScreen(
    onFinished: (account: Account) -> Unit,
    modifier: Modifier = Modifier,
    mode: OnboardingMode = OnboardingMode.FirstLaunch,
    onHandoffStarted: () -> Unit = {},
    onHandoffCancelled: () -> Unit = {},
    onCancel: () -> Unit = {},
    awaitEntered: suspend () -> Unit = {},
    viewModel: OnboardingViewModel = hiltViewModel(
        checkNotNull(LocalViewModelStoreOwner.current) {
            "No ViewModelStoreOwner was provided via LocalViewModelStoreOwner"
        },
        null,
    ),
) {
    // Before the first read, so the first frame never shows the state of an earlier flow.
    remember(viewModel, mode) { viewModel.configure(mode) }
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    val toolbarColor = MaterialTheme.colorScheme.surface.toArgb()
    val context = LocalContext.current
    // The committed account waits here until the hand-off animation lets the app in.
    var completion by remember { mutableStateOf<OnboardingEvent.Completed?>(null) }
    val addingAccount = mode == OnboardingMode.AddAccount

    // Leaving drops whatever the flow staged, saved or not.
    if (addingAccount) {
        DisposableEffect(viewModel) {
            onDispose { viewModel.reset(OnboardingMode.AddAccount) }
        }
    }

    val elearningSignIn = rememberBrowserSignIn { viewModel.onElearningRedirect(it.toString()) }

    LaunchedEffect(viewModel) {
        viewModel.events.collect { event ->
            when (event) {
                is OnboardingEvent.OpenCustomTab -> {
                    val opened = elearningSignIn.launch(
                        url = event.url,
                        redirectScheme = ElearningAuthenticator.CALLBACK_SCHEME,
                        toolbarColor = toolbarColor,
                        private = event.private,
                    )
                    if (!opened) viewModel.onElearningBrowserUnavailable()
                }
                is OnboardingEvent.OpenUrl -> context.launchCustomTab(event.url, toolbarColor)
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
        callbacks = viewModel.toCallbacks(),
        readyToEnter = completion != null,
        onEnterApp = { completion?.let { onFinished(it.account) } },
        onHandoffStarted = onHandoffStarted,
        onHandoffCancelled = onHandoffCancelled,
        onClose = onCancel.takeIf { addingAccount },
        playIntro = addingAccount,
        awaitEntered = awaitEntered,
        modifier = modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.surface),
    )
}

class OnboardingCallbacks(
    val onBack: () -> Unit = {},
    val onNext: () -> Unit = {},
    val onEmailChange: (String) -> Unit = {},
    val onEsse3PasswordChange: (String) -> Unit = {},
    val onConnectEsse3: () -> Unit = {},
    val onFinishEsse3SignIn: () -> Unit = {},
    val onDismissError: () -> Unit = {},
    val onRetryError: () -> Unit = {},
    val onToggleCareer: (CareerId) -> Unit = {},
    val onShowCoursesOf: (CareerId) -> Unit = {},
    val onOpenSharedCalendarLink: (String) -> Unit = {},
    val onSharedCalendarPreviewNameChange: (String) -> Unit = {},
    val onAddSharedCalendarPreview: () -> Unit = {},
    val onDismissSharedCalendarPreview: () -> Unit = {},
    val onRemoveSharedCalendar: (Int) -> Unit = {},
    val onToggleCourse: (String) -> Unit = {},
    val onCourseSplitChange: (String, SplitChoice) -> Unit = { _, _ -> },
    val onCourseSplitsNeeded: (String) -> Unit = {},
    val onRetryCourses: () -> Unit = {},
    val onSearchCourses: suspend (Int, String) -> CourseSearchResult = { _, _ -> CourseSearchResult(emptyList()) },
    val onAddCourse: suspend (OfferedCourse) -> Unit = {},
    val onSubscribeToSpace: (ElearningSpace) -> Unit = {},
    val onSubscribeToAllSpaces: () -> Unit = {},
    val onRetryElearningCourses: () -> Unit = {},
    val onLaunchElearning: () -> Unit = {},
    val onChangeElearningAccount: () -> Unit = {},
    val onPrepareAffluences: () -> Unit = {},
    val onCheckAffluencesBookings: () -> Unit = {},
    val onAffluencesEmailChange: (String) -> Unit = {},
    val onUseAnotherAffluencesEmail: () -> Unit = {},
    val onClearAffluencesNoBookings: () -> Unit = {},
    val onSendAffluences: () -> Unit = {},
    val onVerifyAffluences: () -> Unit = {},
    val onCheckAffluencesSilently: () -> Unit = {},
    val onDismissAffluencesFeedback: () -> Unit = {},
    val onSkipAffluences: () -> Unit = {},
    val onMensaEmailChange: (String) -> Unit = {},
    val onMensaPasswordChange: (String) -> Unit = {},
    val onConnectMensa: () -> Unit = {},
    val onLoginMensa: (email: String, password: String, alreadySaved: Boolean) -> Unit = { _, _, _ -> },
    val onFinishMensaSignIn: () -> Unit = {},
    val onChangeMensaPassword: (String) -> Unit = {},
    val onKeepTemporaryMensaPassword: () -> Unit = {},
    val onSkipMensa: () -> Unit = {},
    val onCoffeecAppPhoneChange: (String) -> Unit = {},
    val onCoffeecAppRegionChange: (String) -> Unit = {},
    val onCoffeecAppPasswordChange: (String) -> Unit = {},
    val onConnectCoffeecApp: () -> Unit = {},
    val onFinishCoffeecAppSignIn: () -> Unit = {},
    val onSkipCoffeecApp: () -> Unit = {},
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
    onToggleCareer = ::toggleCareer,
    onShowCoursesOf = ::showCoursesOf,
    onOpenSharedCalendarLink = ::openSharedCalendarLink,
    onSharedCalendarPreviewNameChange = ::setSharedCalendarPreviewName,
    onAddSharedCalendarPreview = ::addSharedCalendarPreview,
    onDismissSharedCalendarPreview = ::dismissSharedCalendarPreview,
    onRemoveSharedCalendar = ::removeSharedCalendar,
    onToggleCourse = ::toggleCourse,
    onCourseSplitChange = ::setCourseSplit,
    onCourseSplitsNeeded = ::loadCourseSplits,
    onRetryCourses = ::retryCourses,
    onSearchCourses = ::searchCourses,
    onAddCourse = ::addCourse,
    onSubscribeToSpace = ::subscribeToSpace,
    onSubscribeToAllSpaces = ::subscribeToAllSpaces,
    onRetryElearningCourses = ::retryElearningCourses,
    onLaunchElearning = ::launchElearningBrowserLogin,
    onChangeElearningAccount = ::changeElearningAccount,
    onPrepareAffluences = ::prepareAffluencesModal,
    onCheckAffluencesBookings = ::checkAffluencesBookings,
    onAffluencesEmailChange = ::setAffluencesEmail,
    onUseAnotherAffluencesEmail = ::useAnotherAffluencesEmail,
    onClearAffluencesNoBookings = ::clearAffluencesNoBookings,
    onSendAffluences = ::sendAffluencesVerification,
    onVerifyAffluences = ::verifyAffluencesLink,
    onCheckAffluencesSilently = ::checkAffluencesSilently,
    onDismissAffluencesFeedback = ::dismissAffluencesFeedback,
    onSkipAffluences = ::skipAffluences,
    onMensaEmailChange = ::setMensaEmail,
    onMensaPasswordChange = ::setMensaPassword,
    onConnectMensa = { connectMensa() },
    onLoginMensa = { email, password, alreadySaved -> connectMensa(email, password, offerSave = !alreadySaved) },
    onFinishMensaSignIn = ::finishMensaSignIn,
    onChangeMensaPassword = ::changeMensaPassword,
    onKeepTemporaryMensaPassword = ::keepTemporaryMensaPassword,
    onSkipMensa = ::skipMensa,
    onCoffeecAppPhoneChange = ::setCoffeecAppPhone,
    onCoffeecAppRegionChange = ::setCoffeecAppRegion,
    onCoffeecAppPasswordChange = ::setCoffeecAppPassword,
    onConnectCoffeecApp = ::connectCoffeecApp,
    onFinishCoffeecAppSignIn = ::finishCoffeecAppSignIn,
    onSkipCoffeecApp = ::skipCoffeecApp,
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
fun OnboardingContent(
    state: OnboardingUiState,
    applySystemBarPadding: Boolean,
    callbacks: OnboardingCallbacks,
    modifier: Modifier = Modifier,
    readyToEnter: Boolean = false,
    onEnterApp: () -> Unit = {},
    onHandoffStarted: () -> Unit = {},
    onHandoffCancelled: () -> Unit = {},
    onClose: (() -> Unit)? = null,
    playIntro: Boolean = false,
    awaitEntered: suspend () -> Unit = {},
) {
    val isOnline = LocalIsOnline.current
    val haptic = rememberHapticManager()
    val scope = rememberCoroutineScope()
    val step = state.currentStep
    val addingAccount = state.mode == OnboardingMode.AddAccount
    val showTourMedia = !addingAccount
    val reducedMotion = rememberReducedMotion()
    // The 3D phone belongs to the first launch; adding an account keeps the flat mockup its zoom grows from.
    val use3D = state.mode == OnboardingMode.FirstLaunch

    var showEsse3Modal by rememberSaveable { mutableStateOf(false) }
    var showAffluencesModal by rememberSaveable { mutableStateOf(false) }
    var showMensaModal by rememberSaveable { mutableStateOf(false) }
    var showCoffeecAppModal by rememberSaveable { mutableStateOf(false) }
    val esse3SheetController = remember { ModalSheetController() }
    val affluencesSheetController = remember { ModalSheetController() }
    val mensaSheetController = remember { ModalSheetController() }
    val coffeecAppSheetController = remember { ModalSheetController() }
    val errorSheetController = remember { ModalSheetController() }

    var rootBounds by remember { mutableStateOf(Rect.Zero) }
    var stepAreaBounds by remember { mutableStateOf<Rect?>(null) }
    val gatherProgress = remember { Animatable(0f) }
    var rootCoords by remember { mutableStateOf<LayoutCoordinates?>(null) }
    var welcomePhoneCoords by remember { mutableStateOf<LayoutCoordinates?>(null) }
    var welcomeSlide by remember { mutableIntStateOf(0) }
    var completePhoneCoords by remember { mutableStateOf<LayoutCoordinates?>(null) }
    var completePreviewDayIndex by remember { mutableIntStateOf(0) }
    // The intro opens on the app's side of the zoom, the wordmark alone on the surface.
    val introPlays = remember { playIntro && !reducedMotion }
    var zoomStartBounds by remember { mutableStateOf<Rect?>(null) }
    var zoomRootSize by remember { mutableStateOf(IntSize.Zero) }
    var zoomingToApp by remember { mutableStateOf(introPlays) }
    // The step whose mockup the zoom grows from or shrinks into.
    var zoomStep by remember { mutableStateOf(OnboardingStep.Welcome) }
    val zoomProgress = remember { Animatable(if (introPlays) 1f else 0f) }
    var introRunning by remember { mutableStateOf(introPlays) }
    var handoffJob by remember { mutableStateOf<Job?>(null) }
    var confirmingDiscard by rememberSaveable { mutableStateOf(false) }
    val latestReadyToEnter by rememberUpdatedState(readyToEnter)
    val latestOnEnterApp by rememberUpdatedState(onEnterApp)

    LaunchedEffect(state.error) {
        if (state.error is OnboardingError.CommitFailed) {
            handoffJob?.cancel()
            handoffJob = null
            onHandoffCancelled()
            if (zoomingToApp) {
                zoomingToApp = false
                gatherProgress.snapTo(0f)
                zoomProgress.snapTo(0f)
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

    // The account is being saved under the hand-off, so back has nothing to undo; nor while the
    // app is still shrinking into the Welcome mockup.
    BackHandler(enabled = handoffJob != null || introRunning) {}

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
        if (step != OnboardingStep.CoffeecApp && showCoffeecAppModal) {
            coffeecAppSheetController.hide()
            showCoffeecAppModal = false
        }
        // Leaving the step the hand-off belongs to (the save sent the flow back for a missing sign-in)
        // ends it, or its job would keep waiting and swallow every later Enter tap and back press.
        if (step != zoomStep && handoffJob != null) {
            handoffJob?.cancel()
            handoffJob = null
            onHandoffCancelled()
        }
        if (step != zoomStep && zoomingToApp) {
            zoomingToApp = false
            gatherProgress.snapTo(0f)
            zoomProgress.snapTo(0f)
        }
    }

    LaunchedEffect(Unit) {
        if (!introPlays) return@LaunchedEffect
        awaitEntered()
        delay(INTRO_HOLD_MS.milliseconds)
        val root = rootCoords
        val phone = welcomePhoneCoords
        if (root != null && phone != null && root.isAttached && phone.isAttached) {
            zoomStartBounds = root.localBoundingBoxOf(phone, clipBounds = false)
            zoomRootSize = root.size
            zoomProgress.animateTo(
                targetValue = 0f,
                animationSpec = tween(durationMillis = ZOOM_MS, easing = FastOutSlowInEasing),
            )
        }
        zoomingToApp = false
        zoomStartBounds = null
        introRunning = false
    }

    // Saves the account while the phone zooms into the wordmark, holds the wordmark a beat, then
    // lets the app in once the save is done; the wordmark then flies into the app bar.
    val startPhoneZoomToApp: () -> Unit = start@{
        if (handoffJob != null || state.committing) return@start
        val debugReplay = AppBuildInfo.isDebug && DEBUG_REPLAY_COMPLETE_HANDOFF
        if (!debugReplay) {
            onHandoffStarted()
            callbacks.onFinish()
        }
        handoffJob = scope.launch {
            zoomStep = OnboardingStep.Complete
            val root = rootCoords
            val phone = completePhoneCoords
            if (use3D) {
                zoomingToApp = true
                gatherProgress.snapTo(0f)
                zoomProgress.snapTo(0f)
                // Gather all 15 orbiting services back into the 3D phone.
                gatherProgress.animateTo(
                    targetValue = 1f,
                    animationSpec = tween(durationMillis = 950, easing = FastOutSlowInEasing),
                )
                if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.S) {
                    haptic.spring()
                }
                // Orbital spin of the shapes, fly-out, slow-start logo fly-through and wordmark grow,
                // together with the 3D phone zoom.
                zoomProgress.animateTo(
                    targetValue = 1f,
                    animationSpec = tween(durationMillis = 4_200, easing = FastOutSlowInEasing),
                )
                delay(HANDOFF_HOLD_MS.milliseconds)
                if (debugReplay) {
                    // Loop back to CompleteStep without committing so the transition can be tested repeatedly.
                    zoomingToApp = false
                    gatherProgress.snapTo(0f)
                    zoomProgress.snapTo(0f)
                    handoffJob = null
                    return@launch
                }
            } else if (!reducedMotion && root != null && phone != null && root.isAttached && phone.isAttached) {
                zoomStartBounds = root.localBoundingBoxOf(phone, clipBounds = false)
                zoomRootSize = root.size
                zoomingToApp = true
                if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.S) {
                    haptic.spring()
                }
                zoomProgress.snapTo(0f)
                zoomProgress.animateTo(
                    targetValue = 1f,
                    animationSpec = tween(durationMillis = ZOOM_MS, easing = FastOutSlowInEasing),
                )
                delay(FLAT_HANDOFF_HOLD_MS.milliseconds)
            }
            snapshotFlow { latestReadyToEnter }.first { it }
            latestOnEnterApp()
        }
    }

    // Leaving an added account from its Welcome page grows the mockup back into the app.
    val leaveToApp: () -> Unit = leave@{
        val close = onClose ?: return@leave
        if (handoffJob != null || introRunning) return@leave
        val root = rootCoords
        val phone = welcomePhoneCoords
        val canZoom = !reducedMotion && root != null && phone != null && root.isAttached && phone.isAttached
        handoffJob = scope.launch {
            if (canZoom) {
                zoomStartBounds = root.localBoundingBoxOf(phone, clipBounds = false)
                zoomRootSize = root.size
                zoomStep = OnboardingStep.Welcome
                zoomingToApp = true
                zoomProgress.snapTo(0f)
                zoomProgress.animateTo(
                    targetValue = 1f,
                    animationSpec = tween(durationMillis = ZOOM_MS, easing = FastOutSlowInEasing),
                )
                delay(LEAVE_HOLD_MS.milliseconds)
            }
            close()
        }
    }
    // Leaving after a sign-in would throw it away, so that asks first.
    val requestClose: () -> Unit = {
        if (!state.hasInFlightWork) {
            if (state.hasSignedIn) confirmingDiscard = true else leaveToApp()
        }
    }
    BackHandler(enabled = onClose != null && step == OnboardingStep.Welcome && !state.canGoBack) {
        requestClose()
    }

    val chromeAlphaProvider: () -> Float = {
        if (zoomingToApp) (1f - (zoomProgress.value / 0.35f).coerceIn(0f, 1f)) else 1f
    }
    val use3DCompleteHandoff = use3D && step == OnboardingStep.Complete
    // Pre-warm the Complete 3D phone one step early (e.g. while on Notifications) parked off-screen
    // to the right, then slide it in horizontally in exact lockstep with paperSlideTransition (380ms).
    val prewarm3DComplete = use3D &&
        state.stepIndex >= (state.steps.lastIndex - 1).coerceAtLeast(0)
    val completeHeroSlideFraction by animateFloatAsState(
        targetValue = if (use3DCompleteHandoff) 0f else 1f,
        animationSpec = tween(durationMillis = 380, easing = FastOutSlowInEasing),
        label = "complete_3d_hero_slide",
    )

    val sharedFloatMotion = rememberStandaloneOnboardingFloatMotion()

    // Once the opaque wordmark landing overlay reaches alpha = 1f, immediately unmount Filament
    // and the doodles backdrop so GPU & main thread are 100% idle before MainShell composes and
    // the shared-element wordmark flies into the app bar. Uses derivedStateOf so OnboardingContent
    // never recomposes during the 4.2s zoom animation.
    val landedOnWordmark by remember(zoomingToApp) {
        derivedStateOf { use3D && zoomingToApp && zoomProgress.value >= 1f }
    }

    CompositionLocalProvider(LocalOnboardingFloatMotion provides sharedFloatMotion) {
    Box(
        modifier = modifier
            .fillMaxSize()
            .onGloballyPositioned { rootBounds = it.boundsInRoot() }
            .testTag(OnboardingTestTags.ROOT),
    ) {
        if (!landedOnWordmark) {
            OnboardingDoodlesBackdrop(
                stepIndex = state.stepIndex,
                modifier = Modifier
                    .fillMaxSize()
                    .graphicsLayer {
                        val cAlpha = chromeAlphaProvider()
                        alpha = if (use3DCompleteHandoff) cAlpha else (cAlpha + 0.3f).coerceIn(0f, 1f)
                    },
            )
        }
        if (prewarm3DComplete && !landedOnWordmark) {
            // Full-screen edge-to-edge 3D model for CompleteStep: pre-warmed off-screen right one
            // step early, slides in from the right with paperSlideTransition, then finishes zooming
            // to 1:1 full screen & exact center by zoomProgress = 0.91 so 0.91..1.00 crossfades still.
            val zoomPhaseProvider: () -> Float = { (zoomProgress.value / 0.91f).coerceIn(0f, 1f) }
            // In two columns the phone rests where the Welcome step's does; narrow, a little above the middle.
            val density = LocalDensity.current
            val navigationBarPx = if (applySystemBarPadding) WindowInsets.navigationBars.getBottom(density).toFloat() else 0f
            val slot = stepAreaBounds
                ?.takeIf { with(density) { it.width.toDp() } >= 600.dp }
                ?.let { area ->
                    with(density) {
                        wideHeroSlot(area.translate(-rootBounds.topLeft), navigationBarPx, WIDE_3D_HERO_WIDTH_FRACTION)
                    }
                }
            WelcomePhone3DHero(
                reverseForComplete = true,
                completeGatherProgressProvider = { gatherProgress.value },
                completeZoomProgressProvider = zoomPhaseProvider,
                idleScaleFactor = if (slot == null) 0.54f else 1.05f,
                idleStage = slot,
                modifier = Modifier
                    .fillMaxSize()
                    .graphicsLayer {
                        translationX = size.width * completeHeroSlideFraction
                        translationY = if (slot == null) (-76).dp.toPx() * (1f - zoomPhaseProvider()) else 0f
                        // Keep a tiny non-zero alpha while parked off-screen so HWUI still runs
                        // TextureView.updateTexImage() and completes shader compilation ahead of time.
                        alpha = if (completeHeroSlideFraction >= 0.999f) 0.001f else 1f
                    },
            )
        }
        Column(
            modifier = Modifier
                .fillMaxSize()
                .then(if (applySystemBarPadding) Modifier.statusBarsPadding() else Modifier)
                .graphicsLayer { alpha = if (use3DCompleteHandoff) 1f else chromeAlphaProvider() },
        ) {
            OnboardingTopBar(
                visible = step != OnboardingStep.Welcome,
                canGoBack = state.canGoBack,
                enabled = !state.hasInFlightWork && !zoomingToApp,
                currentStepNumber = state.trackedStepNumber,
                totalSteps = state.trackedStepTotal,
                currentSegmentFill = state.currentSegmentFill,
                onBack = callbacks.onBack,
                modifier = Modifier.graphicsLayer { alpha = if (use3DCompleteHandoff) chromeAlphaProvider() else 1f },
                onClose = requestClose.takeIf { onClose != null },
            )

            AnimatedContent(
                targetState = step,
                transitionSpec = { paperSlideTransition(forward = state.navigatingForward) },
                contentKey = { it },
                label = "onboarding_paper_sheet",
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth()
                    .onGloballyPositioned { stepAreaBounds = it.boundsInRoot() },
            ) { currentStep ->
                when (currentStep) {
                    OnboardingStep.Welcome -> WelcomeStepPage(
                        applySystemBarPadding = applySystemBarPadding,
                        onStart = callbacks.onNext,
                        addingAccount = addingAccount,
                        use3D = use3D,
                        hidePhone = zoomingToApp,
                        onPhonePositioned = { welcomePhoneCoords = it },
                        onSlideChanged = { welcomeSlide = it },
                    )

                    OnboardingStep.Language -> LanguageStep(
                        applySystemBarPadding = applySystemBarPadding,
                        onContinue = callbacks.onNext,
                    )

                    OnboardingStep.Theme -> ThemeStep(
                        applySystemBarPadding = applySystemBarPadding,
                        onContinue = callbacks.onNext,
                    )

                    OnboardingStep.Esse3 -> Esse3StepPage(
                        applySystemBarPadding = applySystemBarPadding,
                        onSignIn = { showEsse3Modal = true },
                    )

                    OnboardingStep.Career -> CareerStepPage(
                        careers = state.careers,
                        followed = state.followedCareerIds,
                        applySystemBarPadding = applySystemBarPadding,
                        onToggle = callbacks.onToggleCareer,
                        onContinue = callbacks.onNext,
                    )

                    OnboardingStep.Courses -> CoursesStepPage(
                        state = state.coursesInView,
                        careers = state.followedCareers,
                        onSelectCareer = callbacks.onShowCoursesOf,
                        applySystemBarPadding = applySystemBarPadding,
                        onToggleCourse = callbacks.onToggleCourse,
                        onSplitChange = callbacks.onCourseSplitChange,
                        onSplitsNeeded = callbacks.onCourseSplitsNeeded,
                        onRetry = callbacks.onRetryCourses,
                        onSearchCourses = callbacks.onSearchCourses,
                        onAddCourse = callbacks.onAddCourse,
                        onContinue = callbacks.onNext,
                    )

                    OnboardingStep.ElearningCourses -> ElearningCoursesStepPage(
                        state = state.elearningCourses,
                        applySystemBarPadding = applySystemBarPadding,
                        onSubscribe = callbacks.onSubscribeToSpace,
                        onSubscribeAll = callbacks.onSubscribeToAllSpaces,
                        onRetry = callbacks.onRetryElearningCourses,
                        onContinue = callbacks.onNext,
                    )

                    OnboardingStep.SharedCalendars -> SharedCalendarsStepPage(
                        calendars = state.sharedCalendars,
                        preview = state.sharedCalendarPreview,
                        applySystemBarPadding = applySystemBarPadding,
                        actions = SharedCalendarsStepActions(
                            onOpenLink = callbacks.onOpenSharedCalendarLink,
                            onPreviewNameChange = callbacks.onSharedCalendarPreviewNameChange,
                            onAddPreview = callbacks.onAddSharedCalendarPreview,
                            onDismissPreview = callbacks.onDismissSharedCalendarPreview,
                            onRemove = callbacks.onRemoveSharedCalendar,
                            onContinue = callbacks.onNext,
                        ),
                    )

                    OnboardingStep.Elearning -> ElearningStepPage(
                        applySystemBarPadding = applySystemBarPadding,
                        loading = state.elearningState == ServiceConnectionState.Loading,
                        onSignIn = callbacks.onLaunchElearning,
                        signedInAs = state.elearningUsername,
                        onContinue = callbacks.onNext,
                        onChangeAccount = callbacks.onChangeElearningAccount,
                    )

                    OnboardingStep.Affluences -> AffluencesStepPage(
                        applySystemBarPadding = applySystemBarPadding,
                        bookings = state.affluencesBookings,
                        finishing = state.committing,
                        onSignIn = {
                            callbacks.onPrepareAffluences()
                            callbacks.onCheckAffluencesBookings()
                            showAffluencesModal = true
                        },
                        onSkip = callbacks.onSkipAffluences,
                        onUseAnotherEmail = {
                            callbacks.onUseAnotherAffluencesEmail()
                            callbacks.onCheckAffluencesBookings()
                            showAffluencesModal = true
                        },
                    )

                    OnboardingStep.Mensa -> MensaStepPage(
                        applySystemBarPadding = applySystemBarPadding,
                        onSignIn = { showMensaModal = true },
                        onSkip = callbacks.onSkipMensa,
                    )

                    OnboardingStep.CoffeecApp -> CoffeecAppStepPage(
                        applySystemBarPadding = applySystemBarPadding,
                        connected = state.coffeecAppState == ServiceConnectionState.Connected,
                        onSignIn = { showCoffeecAppModal = true },
                        onContinue = callbacks.onNext,
                        onSkip = callbacks.onSkipCoffeecApp,
                    )

                    OnboardingStep.CoffeecAppNfc -> CoffeecAppNfcStepPage(
                        applySystemBarPadding = applySystemBarPadding,
                        onContinue = callbacks.onNext,
                        onSkip = callbacks.onNext,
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
                        onEnterApp = startPhoneZoomToApp,
                        use3D = use3D,
                        chromeAlphaProvider = chromeAlphaProvider,
                        hideInlinePhone = zoomingToApp,
                        onPhonePositioned = { completePhoneCoords = it },
                        onPreviewDayChanged = { completePreviewDayIndex = it },
                        addingAccount = addingAccount,
                    )
                }
            }
        }

        if (zoomingToApp) {
            if (use3D) {
                Phone3DWordmarkLandingOverlay(zoomProgressProvider = { zoomProgress.value })
            } else if (zoomStartBounds != null || introRunning) {
                // The intro draws the wordmark before the mockup has been measured, so it needs no bounds.
                PhoneZoomToAppOverlay(
                    phoneBoundsInRoot = zoomStartBounds,
                    rootSize = zoomRootSize,
                    zoomProgress = zoomProgress.value,
                ) {
                    if (zoomStep == OnboardingStep.Welcome) {
                        WelcomeTourScreen(slide = welcomeSlide)
                    } else {
                        CompletePreviewScreen(dayIndex = completePreviewDayIndex)
                    }
                }
            }
        }
    }
    }

    if (confirmingDiscard) {
        DiscardAccountDialog(
            onDiscard = {
                confirmingDiscard = false
                leaveToApp()
            },
            onKeep = { confirmingDiscard = false },
        )
    }

    // A sheet closing because the step moved on keeps showing what it showed, not the reset state.
    val esse3Sheet = rememberHeldWhile(hold = showEsse3Modal && step != OnboardingStep.Esse3, value = state)
    val affluencesSheet = rememberHeldWhile(hold = showAffluencesModal && step != OnboardingStep.Affluences, value = state)
    val mensaSheet = rememberHeldWhile(hold = showMensaModal && step != OnboardingStep.Mensa, value = state)
    val coffeecAppSheet = rememberHeldWhile(
        hold = showCoffeecAppModal && step != OnboardingStep.CoffeecApp,
        value = state,
    )

    if (showEsse3Modal) {
        Esse3LoginModalSheet(
            emailInput = esse3Sheet.emailInput,
            emailError = esse3Sheet.emailError,
            esse3Error = esse3Sheet.esse3Error,
            credentialsRejected = esse3Sheet.esse3CredentialsRejected,
            password = esse3Sheet.esse3Password,
            connectionState = esse3Sheet.esse3State,
            awaitingSave = esse3Sheet.esse3AwaitingSave,
            error = esse3Sheet.error?.takeIf { it.home == OnboardingErrorHome.Esse3 },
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
            email = affluencesSheet.effectiveAffluencesEmail,
            emailEditable = affluencesSheet.affluencesEditingEmail,
            noBookingsEmail = affluencesSheet.affluencesNoBookingsEmail,
            phase = affluencesSheet.affluencesPhase,
            feedback = affluencesSheet.affluencesFeedback,
            error = affluencesSheet.error?.takeIf { it.home == OnboardingErrorHome.Affluences },
            controller = affluencesSheetController,
            onEmailChange = callbacks.onAffluencesEmailChange,
            onUseAnotherEmail = callbacks.onUseAnotherAffluencesEmail,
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
                callbacks.onClearAffluencesNoBookings()
                callbacks.onDismissAffluencesFeedback()
            },
        )
    }

    if (showMensaModal) {
        MensaLoginModalSheet(
            initialEmail = mensaSheet.effectiveMensaEmail,
            password = mensaSheet.mensaPassword,
            connectionState = mensaSheet.mensaState,
            awaitingSave = mensaSheet.mensaAwaitingSave,
            error = mensaSheet.error?.takeIf { it.home == OnboardingErrorHome.Mensa },
            controller = mensaSheetController,
            onLogin = callbacks.onLoginMensa,
            onSaveHandled = callbacks.onFinishMensaSignIn,
            temporaryPassword = mensaSheet.mensaTemporaryPassword,
            passwordChanging = mensaSheet.mensaPasswordChanging,
            passwordChangeFailed = mensaSheet.mensaPasswordChangeFailed,
            onChangePassword = callbacks.onChangeMensaPassword,
            onKeepTemporaryPassword = callbacks.onKeepTemporaryMensaPassword,
            onDismissError = callbacks.onDismissError,
            onDismiss = {
                showMensaModal = false
                callbacks.onDismissError()
            },
        )
    }

    if (showCoffeecAppModal) {
        CoffeecAppLoginModalSheet(
            phone = coffeecAppSheet.coffeecAppPhone,
            region = coffeecAppSheet.coffeecAppRegion,
            password = coffeecAppSheet.coffeecAppPassword,
            connectionState = coffeecAppSheet.coffeecAppState,
            error = coffeecAppSheet.coffeecAppLoginError,
            awaitingSave = coffeecAppSheet.coffeecAppAwaitingSave,
            controller = coffeecAppSheetController,
            onPhoneChange = callbacks.onCoffeecAppPhoneChange,
            onRegionChange = callbacks.onCoffeecAppRegionChange,
            onPasswordChange = callbacks.onCoffeecAppPasswordChange,
            onLogin = callbacks.onConnectCoffeecApp,
            onSaveHandled = callbacks.onFinishCoffeecAppSignIn,
            onDismiss = { showCoffeecAppModal = false },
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

/** [value] while [hold] is false; the last such value while it is true. */
@Composable
private fun <T> rememberHeldWhile(hold: Boolean, value: T): T {
    val held = remember { arrayOfNulls<Any?>(1).also { it[0] = value } }
    if (!hold) held[0] = value
    @Suppress("UNCHECKED_CAST")
    return held[0] as T
}

/** Asks before leaving an add-account flow that has already signed in somewhere. */
@Composable
private fun DiscardAccountDialog(onDiscard: () -> Unit, onKeep: () -> Unit) {
    AlertDialog(
        onDismissRequest = onKeep,
        title = { Text(stringResource(R.string.account_switcher_discard_title)) },
        text = { Text(stringResource(R.string.account_switcher_discard_body)) },
        confirmButton = {
            TextButton(
                onClick = onDiscard,
                modifier = Modifier.testTag(OnboardingTestTags.DISCARD_CONFIRM),
            ) {
                Text(stringResource(R.string.account_switcher_discard_confirm))
            }
        },
        dismissButton = {
            TextButton(onClick = onKeep) { Text(stringResource(R.string.account_switcher_discard_keep)) }
        },
    )
}

private const val ZOOM_MS = 680

/** How long the wordmark holds after the zoom lands, before the app fades in. */
private const val HANDOFF_HOLD_MS = 1_00L

/** The same hold after the flat mockup's zoom, used when adding an account. */
private const val FLAT_HANDOFF_HOLD_MS = 1_000L

/**
 * Debug-only switch for polishing the CompleteStep 3D zoom hand-off: when `true`, debug builds replay the
 * animation and reset back to CompleteStep instead of finishing onboarding.
 */
private const val DEBUG_REPLAY_COMPLETE_HANDOFF = false

/** The same beat when leaving an added account unsaved: nothing is being saved under it. */
private const val LEAVE_HOLD_MS = 250L

/** How long the wordmark rests once it has flown in, before the app shrinks into the mockup. */
private const val INTRO_HOLD_MS = 150L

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

// Each step's own look is previewed in its file under component/; these show the surrounding flow.

@Composable
private fun StepPreview(state: OnboardingUiState, deviceType: DeviceType = DeviceType.Phone) {
    OnboardingPreviewTheme(deviceType = deviceType) {
        OnboardingContent(
            state = state,
            applySystemBarPadding = false,
            callbacks = OnboardingCallbacks(),
        )
    }
}


@OnboardingScreenPreviews
@Composable
private fun WelcomePreviewDoodle() = StepPreview(previewStateAt(OnboardingStep.Welcome), DeviceType.Phone)

@Preview(
    name = "Complete · Dark · Foldable",
    showBackground = true,
    widthDp = 700,
    heightDp = 760,
    uiMode = Configuration.UI_MODE_NIGHT_YES,
    backgroundColor = PreviewBgDark,
)
@Composable
private fun CompleteFoldablePreview() = StepPreview(previewStateAt(OnboardingStep.Complete), DeviceType.Foldable)

@OnboardingScreenPreviews
@Composable
private fun ElearningErrorPreview() = StepPreview(
    previewStateAt(OnboardingStep.Elearning).copy(error = OnboardingError.ElearningFailed(
        SignInFailure.NoConnection)),
)