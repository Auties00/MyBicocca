package it.attendance100.mybicocca.ui.navigation

import android.view.View
import androidx.activity.compose.LocalActivity
import androidx.compose.animation.ContentTransform
import androidx.compose.animation.EnterExitState
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.ExperimentalSharedTransitionApi
import androidx.compose.animation.SharedTransitionLayout
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Modifier
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.LocalViewModelStoreOwner
import androidx.navigation3.runtime.entryProvider
import androidx.navigation3.runtime.rememberNavBackStack
import androidx.navigation3.runtime.rememberSaveableStateHolderNavEntryDecorator
import androidx.navigation3.ui.LocalNavAnimatedContentScope
import androidx.navigation3.ui.NavDisplay
import it.attendance100.mybicocca.core.observability.Journey
import it.attendance100.mybicocca.core.observability.Outcome
import it.attendance100.mybicocca.core.observability.Telemetry
import it.attendance100.mybicocca.core.os.rememberReducedMotion
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import it.attendance100.mybicocca.ui.component.bar.ConnectivityBannerHost
import it.attendance100.mybicocca.ui.component.feedback.LocalSavedDataShown
import it.attendance100.mybicocca.ui.navigation.route.RootPhase
import it.attendance100.mybicocca.ui.navigation.route.RootScreenNames
import it.attendance100.mybicocca.ui.navigation.route.RootRoute
import it.attendance100.mybicocca.ui.navigation.route.toRootRoute
import it.attendance100.mybicocca.ui.navigation.transitions.LocalRootSharedTransitionScope
import it.attendance100.mybicocca.ui.screen.lock.AppLockScreen
import it.attendance100.mybicocca.ui.screen.lock.AppLockViewModel
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingMode
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingScreen
import it.attendance100.mybicocca.ui.theme.LocalIsOnline

/**
 * Root composable of the whole UI: a top-level NavDisplay that cross-fades between login, the
 * main shell and the onboarding of an added account as [RootViewModel] resolves the session
 * phase. Driving the journey through a NavDisplay (rather than a plain AnimatedContent) is what lets the MyBicocca wordmark
 * morph as a native Nav3 shared element (via LocalNavAnimatedContentScope) from the login header
 * into the main app bar; [MainShell] keeps its own inner NavDisplay + SharedTransitionLayout for
 * list-to-detail morphs, and the two shared-transition scopes are deliberately independent
 * ([LocalRootSharedTransitionScope] vs the shell-level scope).
 *
 * The app-wide connectivity band wraps every phase (login included) and pushes the whole app
 * below itself while offline, with LocalIsOnline gating network-dependent actions underneath.
 * The biometric lock screen is a full-screen cover drawn above everything else, and only guards
 * an established session (the signed-in phase).
 */
@Composable
fun AppRoot(
    viewModel: RootViewModel = hiltViewModel(
        checkNotNull(
            LocalViewModelStoreOwner.current
        ) {
            "No ViewModelStoreOwner was provided via LocalViewModelStoreOwner"
        }, null
    ),
    lockViewModel: AppLockViewModel = hiltViewModel(
        checkNotNull(
            LocalViewModelStoreOwner.current
        ) {
            "No ViewModelStoreOwner was provided via LocalViewModelStoreOwner"
        }, null
    ),
) {
    val phase by viewModel.phase.collectAsStateWithLifecycle()
    val locked by lockViewModel.locked.collectAsStateWithLifecycle()
    val isOnline by viewModel.isOnline.collectAsStateWithLifecycle()
    val savedDataShown by viewModel.savedDataShown.collectAsStateWithLifecycle()

    Box(Modifier.fillMaxSize()) {
        ConnectivityBannerHost(isOnline = isOnline) {
            CompositionLocalProvider(LocalIsOnline provides isOnline, LocalSavedDataShown provides savedDataShown) {
                RootNavDisplay(phase = phase, viewModel = viewModel)
            }
        }
        if (locked && (phase is RootPhase.SignedIn || phase == RootPhase.AddingAccount)) {
            AppLockScreen(viewModel = lockViewModel)
        }
    }
}

private const val PHASE_FADE_MS = 500
private const val ONBOARDING_FADE_MS = 1_000

/** Just over the wordmark's flight, so adding an account starts without a wait. */
private const val ADD_ACCOUNT_FADE_MS = 650

/** Longest the still of the onboarding waits for the account switcher to open behind it. */
private const val SWITCHER_WAIT_MS = 1_500L

/**
 * The phase-driven NavDisplay behind [AppRoot], composed only once the phase has resolved. The
 * first non-loading phase seeds the single-entry back stack (the elvis fallback is unreachable);
 * later phase changes replace that entry, each swap playing as a symmetric cross-fade. Adding an
 * account pushes its onboarding over the shell instead and pops back to it, so the shell's saved
 * state (tab, pages) is still there when the onboarding hands back. Leaving that onboarding
 * unfinished slides it down like a sheet, off the account switcher when it was opened from there.
 */
@OptIn(ExperimentalSharedTransitionApi::class)
@Composable
private fun RootNavDisplay(phase: RootPhase, viewModel: RootViewModel) {
    val backStack = rememberNavBackStack(phase.toRootRoute() ?: RootRoute.Login)
    // Going between onboarding and the app fades slower, giving the wordmark time to fly between
    // the onboarding and the app bar.
    var wordmarkFlight by remember { mutableStateOf(false) }
    var enteringAddAccount by remember { mutableStateOf(false) }
    val activity = LocalActivity.current
    val reducedMotion = rememberReducedMotion()
    val scope = rememberCoroutineScope()
    var openedFromSwitcher by rememberSaveable { mutableStateOf(false) }
    // Set while the onboarding leaves unfinished: the shell comes back under a still of it.
    var leaving by remember { mutableStateOf(false) }
    var cover by remember { mutableStateOf<ScreenCover?>(null) }
    var switcherToReopen by remember { mutableStateOf(false) }
    var switcherView by remember { mutableStateOf<View?>(null) }
    val leaveAddAccount: () -> Unit = leave@{
        if (leaving) return@leave
        leaving = true
        scope.launch {
            val still = if (activity == null || reducedMotion) null else ScreenCover.over(activity)
            try {
                cover = still
                switcherView = null
                switcherToReopen = openedFromSwitcher
                viewModel.finishAddingAccount()
                if (still == null) return@launch
                snapshotFlow { backStack.lastOrNull() }.first { it == RootRoute.Main }
                if (openedFromSwitcher) {
                    withTimeoutOrNull(SWITCHER_WAIT_MS) { snapshotFlow { switcherView }.filterNotNull().first() }
                        ?.let(still::coverWindowOf)
                }
                // The shell's first frames are the slow ones; they pass behind the still.
                repeat(3) { withFrameNanos {} }
                still.slideAway()
            } finally {
                still?.discard()
                cover = null
                leaving = false
            }
        }
    }
    LaunchedEffect(phase) {
        val target = phase.toRootRoute() ?: return@LaunchedEffect
        val current = backStack.lastOrNull()
        if (current == target) return@LaunchedEffect
        enteringAddAccount = target == RootRoute.AddAccount
        wordmarkFlight = current == RootRoute.Login || current == RootRoute.AddAccount || target == RootRoute.AddAccount
        val below = backStack.indexOf(target)
        when {
            target == RootRoute.AddAccount && current == RootRoute.Main -> backStack.add(target)
            below >= 0 -> backStack.subList(below + 1, backStack.size).clear()
            else -> {
                backStack.clear()
                backStack.add(target)
            }
        }
    }
    val fade: () -> ContentTransform = {
        val duration = when {
            enteringAddAccount -> ADD_ACCOUNT_FADE_MS
            wordmarkFlight -> ONBOARDING_FADE_MS
            else -> PHASE_FADE_MS
        }
        if (cover != null) {
            EnterTransition.None togetherWith ExitTransition.None
        } else {
            fadeIn(tween(duration)) togetherWith fadeOut(tween(duration))
        }
    }
    // Screen views of the phases outside the shell, keyed on the route so a phase that only
    // refreshes its account does not count twice. The sign-in screen is the first useful screen
    // of a signed-out start, so it ends app start there (later visits find it already ended).
    val rootRoute = phase.toRootRoute()
    LaunchedEffect(rootRoute) {
        when (rootRoute) {
            RootRoute.Login -> {
                Telemetry.screen(RootScreenNames.LOGIN)
                Telemetry.finish(Journey.APP_START, Outcome.OK)
            }
            RootRoute.AddAccount -> Telemetry.screen(RootScreenNames.LOGIN)
            // The shell reports its own screens.
            RootRoute.Main, null -> Unit
        }
    }

    SharedTransitionLayout {
        CompositionLocalProvider(LocalRootSharedTransitionScope provides this) {
            NavDisplay(
                backStack = backStack,
                onBack = {},
                entryDecorators = listOf(rememberSaveableStateHolderNavEntryDecorator()),
                transitionSpec = { fade() },
                popTransitionSpec = { fade() },
                predictivePopTransitionSpec = { fade() },
                entryProvider = entryProvider {
                    entry<RootRoute.Login> {
                        OnboardingScreen(
                            onFinished = { viewModel.onSignedIn() },
                            onHandoffStarted = viewModel::holdForOnboardingHandoff,
                            onHandoffCancelled = viewModel::releaseHandoffHold,
                        )
                    }
                    entry<RootRoute.Main> {
                        MainShell(
                            onAddAccount = {
                                openedFromSwitcher = false
                                viewModel.startAddingAccount()
                            },
                            onAddAccountFromSwitcher = {
                                openedFromSwitcher = true
                                viewModel.startAddingAccount()
                            },
                            openAccountSwitcher = switcherToReopen,
                            onAccountSwitcherOpened = { view ->
                                switcherToReopen = false
                                switcherView = view
                            },
                        )
                    }
                    entry<RootRoute.AddAccount> {
                        val entrance = LocalNavAnimatedContentScope.current.transition
                        OnboardingScreen(
                            mode = OnboardingMode.AddAccount,
                            onFinished = { viewModel.finishAddingAccount() },
                            onCancel = leaveAddAccount,
                            awaitEntered = {
                                snapshotFlow { entrance.currentState == EnterExitState.Visible }.first { it }
                            },
                        )
                    }
                },
            )
        }
    }
}
