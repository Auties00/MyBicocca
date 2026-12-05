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
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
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
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.LocalViewModelStoreOwner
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
import it.attendance100.mybicocca.ui.screen.onboarding.component.CareerStepPage
import it.attendance100.mybicocca.ui.screen.onboarding.component.CompleteStepPage
import it.attendance100.mybicocca.ui.screen.onboarding.component.CoursesStepPage
import it.attendance100.mybicocca.ui.screen.onboarding.component.ElearningCoursesStepPage
import it.attendance100.mybicocca.ui.screen.onboarding.component.FoldersStepActions
import it.attendance100.mybicocca.ui.screen.onboarding.component.FoldersStepPage
import it.attendance100.mybicocca.ui.screen.onboarding.component.ElearningStepPage
import it.attendance100.mybicocca.ui.screen.onboarding.component.Esse3LoginModalSheet
import it.attendance100.mybicocca.ui.screen.onboarding.component.Esse3StepPage
import it.attendance100.mybicocca.ui.screen.onboarding.component.MensaLoginModalSheet
import it.attendance100.mybicocca.ui.screen.onboarding.component.MensaStepPage
import it.attendance100.mybicocca.ui.screen.onboarding.component.NotificationsStepPage
import it.attendance100.mybicocca.ui.screen.onboarding.component.OnboardingErrorHome
import it.attendance100.mybicocca.ui.screen.onboarding.component.OnboardingErrorModalSheet
import it.attendance100.mybicocca.ui.screen.onboarding.component.OnboardingPreviewTheme
import it.attendance100.mybicocca.ui.screen.onboarding.component.OnboardingScreenPreviews
import it.attendance100.mybicocca.ui.screen.onboarding.component.OnboardingTopBar
import it.attendance100.mybicocca.ui.screen.onboarding.component.PhoneZoomToAppOverlay
import it.attendance100.mybicocca.ui.screen.onboarding.component.ThemeStep
import it.attendance100.mybicocca.ui.screen.onboarding.component.WelcomeStepPage
import it.attendance100.mybicocca.ui.screen.onboarding.component.home
import it.attendance100.mybicocca.ui.screen.onboarding.component.previewStateAt
import it.attendance100.mybicocca.ui.theme.LocalIsOnline
import it.attendance100.mybicocca.ui.theme.PreviewBgDark
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlin.time.Duration.Companion.milliseconds

@Composable
fun OnboardingScreen(
    onFinished: (account: Account) -> Unit,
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
    val toolbarColor = MaterialTheme.colorScheme.surface.toArgb()
    val context = LocalContext.current
    // The committed account waits here until the hand-off animation lets the app in.
    var completion by remember { mutableStateOf<OnboardingEvent.Completed?>(null) }

    LaunchedEffect(viewModel) {
        viewModel.configure(OnboardingMode.FirstLaunch)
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
        modifier = modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.surface),
    )
}

/**
 * The add-account flow inside the account switcher. [header] sits above the step bar; the switcher
 * puts its exit button there. Back on the first step is left to the switcher, which seeks its own
 * transition with the gesture.
 */
@Composable
fun AddAccountOnboardingSheet(
    onFinished: (account: Account) -> Unit,
    modifier: Modifier = Modifier,
    header: @Composable () -> Unit = {},
    viewModel: OnboardingViewModel = hiltViewModel(),
) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    val toolbarColor = MaterialTheme.colorScheme.surface.toArgb()
    val context = LocalContext.current

    LaunchedEffect(viewModel) {
        viewModel.configure(OnboardingMode.AddAccount)
    }

    DisposableEffect(viewModel) {
        onDispose { viewModel.reset(OnboardingMode.AddAccount) }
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
                is OnboardingEvent.Completed -> onFinished(event.account)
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
        modifier = modifier,
        header = header,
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
    val onToggleCareer: (CareerId) -> Unit = {},
    val onShowCoursesOf: (CareerId) -> Unit = {},
    val onOpenFolderLink: (String) -> Unit = {},
    val onFolderPreviewNameChange: (String) -> Unit = {},
    val onAddFolderPreview: () -> Unit = {},
    val onDismissFolderPreview: () -> Unit = {},
    val onRemoveFriendFolder: (Int) -> Unit = {},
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
    onOpenFolderLink = ::openFolderLink,
    onFolderPreviewNameChange = ::setFolderPreviewName,
    onAddFolderPreview = ::addFolderPreview,
    onDismissFolderPreview = ::dismissFolderPreview,
    onRemoveFriendFolder = ::removeFriendFolder,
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
    callbacks: OnboardingCallbacks,
    modifier: Modifier = Modifier,
    readyToEnter: Boolean = false,
    onEnterApp: () -> Unit = {},
    onHandoffStarted: () -> Unit = {},
    onHandoffCancelled: () -> Unit = {},
    header: @Composable () -> Unit = {},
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
        if (step == OnboardingStep.Affluences) callbacks.onCheckAffluencesBookings()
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
                if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.S) {
                    haptic.spring()
                }
                zoomProgress.snapTo(0f)
                zoomProgress.animateTo(
                    targetValue = 1f,
                    animationSpec = tween(durationMillis = 680, easing = FastOutSlowInEasing),
                )
                delay(HANDOFF_HOLD_MS.milliseconds)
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
            header()
            OnboardingTopBar(
                visible = step != OnboardingStep.Welcome,
                canGoBack = state.canGoBack,
                enabled = !state.hasInFlightWork && !zoomingToApp,
                currentStepNumber = state.trackedStepNumber,
                totalSteps = state.trackedStepTotal,
                currentSegmentFill = state.currentSegmentFill,
                onBack = callbacks.onBack,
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
                when (currentStep) {
                    OnboardingStep.Welcome -> WelcomeStepPage(
                        applySystemBarPadding = applySystemBarPadding,
                        onStart = callbacks.onNext,
                    )

                    OnboardingStep.Theme -> ThemeStep(
                        applySystemBarPadding = applySystemBarPadding,
                        onContinue = callbacks.onNext,
                    )

                    OnboardingStep.Esse3 -> Esse3StepPage(
                        applySystemBarPadding = applySystemBarPadding,
                        showTourMedia = showTourMedia,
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

                    OnboardingStep.Folders -> FoldersStepPage(
                        folders = state.friendFolders,
                        preview = state.folderPreview,
                        applySystemBarPadding = applySystemBarPadding,
                        actions = FoldersStepActions(
                            onOpenLink = callbacks.onOpenFolderLink,
                            onPreviewNameChange = callbacks.onFolderPreviewNameChange,
                            onAddPreview = callbacks.onAddFolderPreview,
                            onDismissPreview = callbacks.onDismissFolderPreview,
                            onRemove = callbacks.onRemoveFriendFolder,
                            onContinue = callbacks.onNext,
                        ),
                    )

                    OnboardingStep.Elearning -> ElearningStepPage(
                        applySystemBarPadding = applySystemBarPadding,
                        showTourMedia = showTourMedia,
                        loading = state.elearningState == ServiceConnectionState.Loading,
                        onSignIn = callbacks.onLaunchElearning,
                        signedInAs = state.elearningUsername,
                        onContinue = callbacks.onNext,
                        onChangeAccount = callbacks.onChangeElearningAccount,
                    )

                    OnboardingStep.Affluences -> AffluencesStepPage(
                        applySystemBarPadding = applySystemBarPadding,
                        showTourMedia = showTourMedia,
                        bookings = state.affluencesBookings,
                        finishing = state.committing,
                        onSignIn = {
                            callbacks.onPrepareAffluences()
                            showAffluencesModal = true
                        },
                        onSkip = callbacks.onSkipAffluences,
                        onUseAnotherEmail = {
                            callbacks.onUseAnotherAffluencesEmail()
                            showAffluencesModal = true
                        },
                    )

                    OnboardingStep.Mensa -> MensaStepPage(
                        applySystemBarPadding = applySystemBarPadding,
                        showTourMedia = showTourMedia,
                        onSignIn = { showMensaModal = true },
                        onSkip = callbacks.onSkipMensa,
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

    // A sheet closing because the step moved on keeps showing what it showed, not the reset state.
    val esse3Sheet = rememberHeldWhile(hold = showEsse3Modal && step != OnboardingStep.Esse3, value = state)
    val affluencesSheet = rememberHeldWhile(
        // Adding an account ends on this step, so the sheet also stays put while the account saves.
        hold = showAffluencesModal && (step != OnboardingStep.Affluences || state.committing),
        value = state,
    )
    val mensaSheet = rememberHeldWhile(hold = showMensaModal && step != OnboardingStep.Mensa, value = state)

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

// Each step's own look is previewed in its file under component/; these show the flow around it.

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
private fun ElearningErrorPreview() = StepPreview(
    previewStateAt(OnboardingStep.Elearning).copy(error = OnboardingError.ElearningFailed(SignInFailure.NoConnection)),
)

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
