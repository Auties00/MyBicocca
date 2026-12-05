package it.attendance100.mybicocca.ui.screen.account.subscreen.accountSwitcher

import android.annotation.SuppressLint
import androidx.activity.compose.PredictiveBackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.ContentTransform
import androidx.compose.animation.SizeTransform
import androidx.compose.animation.core.FastOutLinearInEasing
import androidx.compose.animation.core.SeekableTransitionState
import androidx.compose.animation.core.rememberTransition
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.material3.Text
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import kotlinx.coroutines.launch
import kotlin.coroutines.cancellation.CancellationException
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.ExperimentalAnimationApi
import androidx.compose.animation.core.tween
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.MotionScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.LocalViewModelStoreOwner
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.os.ProvideHapticManager
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.domain.model.account.AcademicIdentity
import it.attendance100.mybicocca.domain.model.account.Account
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.account.LearningIdentity
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.CareerStatus
import it.attendance100.mybicocca.ui.component.modal.LocalSheetDismissControl
import it.attendance100.mybicocca.ui.component.modal.SheetContainerStyle
import it.attendance100.mybicocca.ui.navigation.route.SheetRoute
import it.attendance100.mybicocca.ui.screen.account.AccountViewModel
import it.attendance100.mybicocca.ui.screen.account.subscreen.accountSwitcher.component.AddAccountCard
import it.attendance100.mybicocca.ui.screen.account.subscreen.accountSwitcher.component.ProfileCard
import it.attendance100.mybicocca.ui.screen.account.subscreen.accountSwitcher.component.RemoveSwipeBackground
import it.attendance100.mybicocca.ui.screen.account.subscreen.accountSwitcher.component.SwipeToRemoveBox
import it.attendance100.mybicocca.ui.screen.account.subscreen.accountSwitcher.component.UndoRemovalBar
import it.attendance100.mybicocca.ui.screen.onboarding.AddAccountOnboardingSheet
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingViewModel
import it.attendance100.mybicocca.ui.theme.BicoccaTheme
import it.attendance100.mybicocca.ui.theme.PreviewBgLowest
import java.io.File
import java.time.Instant
import androidx.compose.animation.ExperimentalSharedTransitionApi
import androidx.compose.animation.SharedTransitionLayout
import androidx.compose.animation.SharedTransitionScope
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.TextButton
import androidx.compose.runtime.rememberUpdatedState
import it.attendance100.mybicocca.ui.screen.account.subscreen.accountSwitcher.component.AddAccountExitButton

private val CardShape = RoundedCornerShape(28.dp)
private val PageShape = RoundedCornerShape(topStart = 24.dp, topEnd = 24.dp)
private const val ADD_ACCOUNT_KEY = "__add_account__"
private const val ADD_ACCOUNT_MORPH_KEY = "add_account_morph"
private const val PROFILE_MORPH_KEY = "profile_morph"

/**
 * Container look of the account switcher sheet ([SheetRoute.AccountSwitcher]): larger corners,
 * an invisible handle spacer and no window insets, since the add-account page grows to the full
 * screen height and lays out its own insets.
 */
val AccountSwitcherSheetStyle = SheetContainerStyle(
    shape = RoundedCornerShape(topStart = 40.dp, topEnd = 40.dp),
    dragHandle = { Box(Modifier.padding(top = AccountSwitcherHandleHeight)) },
    contentWindowInsets = { WindowInsets(0) },
)

private val AccountSwitcherHandleHeight = 16.dp

/** What the account sheet shows: the roster, or one of the full-height pages rising over it. */
enum class AccountSheetLayer { Roster, AddAccount, Profile }

/**
 * The account switcher sheet page: the roster of stored accounts, with the add-account sign-in or
 * the Profile ([profile]) rising over it and growing the sheet to the full screen height. Tapping
 * the active account's card opens the Profile, the card turning into its exit button; tapping the
 * add-account tile opens the sign-in the same way. The roster draws its own title row and the
 * pages above it their own headers, so the route declares `sheetHeaderInPage()`.
 *
 * Back is predictive on both levels: on a page above the roster it seeks that page back down (and
 * rewinds when cancelled); on the roster it falls through to the sheet, which slides down with the
 * gesture. While a page is up the sheet cannot be swiped away: a swipe, scrim tap or back press
 * returns to the roster instead, so a half-typed sign-in is never dropped silently; while the
 * sign-in request is in flight none of them has any effect.
 */
@SuppressLint("ConfigurationScreenWidthHeight")
@OptIn(ExperimentalAnimationApi::class, ExperimentalSharedTransitionApi::class)
@Composable
fun AccountSwitcherPage(
    onOpenSettings: () -> Unit,
    viewModel: AccountViewModel = hiltViewModel(),
    onboardingViewModel: OnboardingViewModel = hiltViewModel(
        checkNotNull(
            LocalViewModelStoreOwner.current
        ) {
            "No ViewModelStoreOwner was provided via LocalViewModelStoreOwner"
        }, null
    ),
    startOn: AccountSheetLayer = AccountSheetLayer.Roster,
    profile: @Composable (onExit: () -> Unit, exitMorph: Modifier, exitArrow: Modifier, modifier: Modifier) -> Unit =
        { _, _, _, _ -> },
) {
    val accounts by viewModel.accounts.collectAsStateWithLifecycle()
    val active by viewModel.activeAccount.collectAsStateWithLifecycle()
    val photos by viewModel.photos.collectAsStateWithLifecycle()
    val pending by viewModel.pendingRemoval.collectAsStateWithLifecycle()
    val onboardingState by onboardingViewModel.uiState.collectAsStateWithLifecycle()
    val inflight = onboardingState.hasInFlightWork

    val motion = MaterialTheme.motionScheme
    val control = LocalSheetDismissControl.current

    LaunchedEffect(viewModel) { viewModel.loadMissingPhotos() }

    var layer by rememberSaveable { mutableStateOf(startOn) }
    var confirmingDiscard by rememberSaveable { mutableStateOf(false) }
    val signedIn by rememberUpdatedState(onboardingState.hasSignedIn)
    // Leaving after a sign-in would throw it away, so that asks first.
    val requestExit: () -> Unit = {
        when (layer) {
            AccountSheetLayer.AddAccount -> if (!inflight) {
                if (signedIn) confirmingDiscard = true else layer = AccountSheetLayer.Roster
            }
            AccountSheetLayer.Profile -> layer = AccountSheetLayer.Roster
            AccountSheetLayer.Roster -> Unit
        }
    }

    SideEffect {
        control?.gesturesEnabled = layer == AccountSheetLayer.Roster
        control?.confirmDismiss = {
            if (layer != AccountSheetLayer.Roster) {
                requestExit()
                false
            } else {
                true
            }
        }
    }

    val seekableState = remember { SeekableTransitionState(layer) }
    val transition = rememberTransition(seekableState, label = "accountSheetLayer")
    // Also finishes a committed back gesture, from wherever the finger left the seek.
    LaunchedEffect(layer) {
        if (seekableState.currentState != layer || seekableState.targetState != layer) {
            seekableState.animateTo(layer, tween(durationMillis = 800, easing = FastOutLinearInEasing))
        }
    }
    // A cancelled gesture cancels the handler's own job, so the rewind must run elsewhere.
    val rewindScope = rememberCoroutineScope()
    // Later sign-in steps go back a step instead, inside the sign-in itself.
    val backSeeks = when (layer) {
        AccountSheetLayer.AddAccount -> !inflight && !onboardingState.canGoBack
        AccountSheetLayer.Profile -> true
        AccountSheetLayer.Roster -> false
    }
    PredictiveBackHandler(enabled = backSeeks) { progress ->
        val from = layer
        try {
            progress.collect { backEvent -> seekableState.seekTo(backEvent.progress, targetState = AccountSheetLayer.Roster) }
        } catch (cancelled: CancellationException) {
            rewindScope.launch { seekableState.animateTo(from) }
            throw cancelled
        }
        if (from == AccountSheetLayer.AddAccount && signedIn) {
            rewindScope.launch { seekableState.animateTo(from) }
            confirmingDiscard = true
        } else {
            layer = AccountSheetLayer.Roster
        }
    }

    val activeId = active?.id
    val ordered = remember(accounts, activeId) {
        accounts.sortedByDescending { it.id == activeId }
    }
    var lastRemovedName by remember { mutableStateOf("") }
    LaunchedEffect(pending) { pending?.let { lastRemovedName = it.displayName } }

    val screenHeight = LocalConfiguration.current.screenHeightDp.dp
    val maxListHeight = screenHeight * 0.68f
    val topWindowInset = WindowInsets.safeDrawing.asPaddingValues(LocalDensity.current).calculateTopPadding()
    val fullHeight = Modifier
        .fillMaxWidth()
        .height(screenHeight - topWindowInset - AccountSwitcherHandleHeight)

    // The overlay the morph flies in sits outside the clipped page, so it is never cut off mid-flight.
    SharedTransitionLayout {
    Box(
        modifier = Modifier
            .padding(horizontal = 16.dp)
            .clip(PageShape),
    ) {
        transition.AnimatedContent(
            modifier = Modifier.fillMaxWidth(),
            transitionSpec = { addAccountTransform(forward = targetState != AccountSheetLayer.Roster) },
            contentKey = { it },
        ) { shown ->
            // The add-account tile and the sign-in's exit button are one element in two shapes,
            // and so are the active account's card and the Profile's exit button.
            @Composable
            fun morph(key: String) = Modifier.sharedBounds(
                sharedContentState = rememberSharedContentState(key),
                animatedVisibilityScope = this,
                resizeMode = SharedTransitionScope.ResizeMode.RemeasureToBounds,
                boundsTransform = { _, _ -> addAccountMotion() },
            )
            val fadingIn = Modifier.animateEnterExit(
                enter = fadeIn(tween(durationMillis = 250, delayMillis = 150)),
                exit = fadeOut(tween(durationMillis = 120)),
            )
            when (shown) {
                AccountSheetLayer.AddAccount -> AddAccountOnboardingSheet(
                    modifier = fullHeight,
                    onFinished = { layer = AccountSheetLayer.Roster },
                    header = {
                        AddAccountExitButton(
                            onClick = requestExit,
                            enabled = !inflight,
                            morphModifier = morph(ADD_ACCOUNT_MORPH_KEY),
                            arrowModifier = fadingIn,
                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 8.dp),
                        )
                    },
                    viewModel = onboardingViewModel,
                )

                AccountSheetLayer.Profile -> profile(requestExit, morph(PROFILE_MORPH_KEY), fadingIn, fullHeight)

                AccountSheetLayer.Roster -> AccountsScene(
                    modifier = Modifier
                        .fillMaxWidth()
                        .wrapContentHeight(),
                    ordered = ordered,
                    activeId = activeId,
                    photos = photos,
                    pending = pending,
                    lastRemovedName = lastRemovedName,
                    maxListHeight = maxListHeight,
                    motion = motion,
                    onOpenDetails = { layer = AccountSheetLayer.Profile },
                    onOpenSettings = { control?.dismiss(); onOpenSettings() },
                    onSwitchAccount = { viewModel.switchAccount(it) },
                    onRequestRemove = { viewModel.requestRemove(it) },
                    onUndoRemove = { viewModel.undoRemove() },
                    onAddAccount = { layer = AccountSheetLayer.AddAccount },
                    addAccountMorph = morph(ADD_ACCOUNT_MORPH_KEY),
                    profileMorph = morph(PROFILE_MORPH_KEY),
                    addAccountGlyph = Modifier.animateEnterExit(
                        enter = fadeIn(tween(durationMillis = 250, delayMillis = 150)) + scaleIn(),
                        exit = fadeOut(tween(durationMillis = 150)) + scaleOut(tween(durationMillis = 200)),
                    ),
                    addAccountLabel = fadingIn,
                )
            }
        }
    }
    }

    if (confirmingDiscard) {
        DiscardAccountDialog(
            onDiscard = {
                confirmingDiscard = false
                layer = AccountSheetLayer.Roster
            },
            onKeep = { confirmingDiscard = false },
        )
    }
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
                modifier = Modifier.testTag(AccountSwitcherTestTags.DISCARD_ACCOUNT_CONFIRM),
            ) {
                Text(stringResource(R.string.account_switcher_discard_confirm))
            }
        },
        dismissButton = {
            TextButton(onClick = onKeep) { Text(stringResource(R.string.account_switcher_discard_keep)) }
        },
    )
}

/**
 * The slides, the sheet's height and the morph share one curve, so a back gesture seeks them in
 * step and the morphing button stays above the sign-in's step bar the whole way.
 */
private fun <T> addAccountMotion() = tween<T>(durationMillis = 500, easing = FastOutSlowInEasing)

/** The sign-in rises over the roster (and sinks back), the sheet's height following. */
private fun addAccountTransform(forward: Boolean): ContentTransform {
    val enter = slideInVertically(addAccountMotion()) { h -> if (forward) h else -h } +
        fadeIn(tween(durationMillis = 400), initialAlpha = 0.2f)
    val exit = slideOutVertically(addAccountMotion()) { h -> if (forward) -h else h } +
        fadeOut(tween(durationMillis = 400), targetAlpha = 0.2f)
    return ContentTransform(
        targetContentEnter = enter,
        initialContentExit = exit,
        sizeTransform = SizeTransform(clip = true) { _, _ -> addAccountMotion() },
    )
}

/** The gear at the trailing edge of the roster's title row, opening the app settings. */
@Composable
internal fun AccountSwitcherSettingsShortcut(onClick: () -> Unit, modifier: Modifier = Modifier) {
    val haptic = rememberHapticManager()
    IconButton(
        onClick = { haptic.tap(); onClick() },
        modifier = modifier.testTag(AccountSwitcherTestTags.SETTINGS_SHORTCUT),
    ) {
        Icon(
            imageVector = Icons.Default.Settings,
            contentDescription = stringResource(R.string.account_switcher_settings),
            tint = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

@Composable
internal fun AccountsScene(
    modifier: Modifier,
    ordered: List<Account>,
    activeId: AccountId?,
    photos: Map<AccountId, File?>,
    pending: Account?,
    lastRemovedName: String,
    maxListHeight: Dp,
    motion: MotionScheme,
    onOpenDetails: () -> Unit,
    onOpenSettings: () -> Unit,
    onSwitchAccount: (AccountId) -> Unit,
    onRequestRemove: (Account) -> Unit,
    onUndoRemove: () -> Unit,
    onAddAccount: () -> Unit,
    addAccountMorph: Modifier = Modifier,
    profileMorph: Modifier = Modifier,
    addAccountGlyph: Modifier = Modifier,
    addAccountLabel: Modifier = Modifier,
) {
    Column(
        modifier = modifier
            .testTag(AccountSwitcherTestTags.ROSTER)
            .padding(top = 8.dp, bottom = 24.dp),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(top = 4.dp, bottom = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = stringResource(R.string.account_switcher_title),
                style = MaterialTheme.typography.titleLarge,
                fontWeight = FontWeight.Bold,
                color = MaterialTheme.colorScheme.onSurface,
                modifier = Modifier.padding(start = 8.dp),
            )
            Spacer(Modifier.weight(1f))
            AccountSwitcherSettingsShortcut(onClick = onOpenSettings)
        }

        LazyColumn(
            modifier = Modifier.heightIn(max = maxListHeight),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            items(ordered, key = { it.id.value }) { account ->
                val isPending = pending?.id == account.id

                AnimatedVisibility(
                    visible = !isPending,
                    enter = expandVertically(motion.defaultSpatialSpec()) + fadeIn(motion.defaultEffectsSpec()),
                    exit = shrinkVertically(motion.defaultSpatialSpec()) + fadeOut(motion.defaultEffectsSpec()),
                    modifier = Modifier.animateItem(
                        fadeInSpec = motion.defaultEffectsSpec(),
                        fadeOutSpec = motion.defaultEffectsSpec(),
                        placementSpec = motion.defaultSpatialSpec(),
                    ),
                ) {
                    SwipeToRemoveBox(
                        pendingRemoval = isPending,
                        onConfirmRemove = { onRequestRemove(account) },
                        background = { armed, revealed ->
                            RemoveSwipeBackground(
                                armed = armed,
                                revealed = revealed,
                                shape = CardShape,
                            )
                        },
                    ) {
                        ProfileCard(
                            account = account,
                            isActive = account.id == activeId,
                            photo = photos[account.id],
                            onOpenDetails = onOpenDetails,
                            onSwitchAccount = { onSwitchAccount(account.id) },
                            morphModifier = if (account.id == activeId) profileMorph else Modifier,
                            modifier = Modifier.testTag(AccountSwitcherTestTags.account(account.id)),
                        )
                    }
                }
            }

            item(key = ADD_ACCOUNT_KEY) {
                AddAccountCard(
                    onClick = onAddAccount,
                    morphModifier = addAccountMorph,
                    glyphModifier = addAccountGlyph,
                    labelModifier = addAccountLabel,
                    modifier = Modifier
                        .testTag(AccountSwitcherTestTags.ADD_ACCOUNT)
                        .animateItem(
                            placementSpec = motion.defaultSpatialSpec(),
                        ),
                )
            }
        }

        AnimatedVisibility(
            visible = pending != null,
            enter = slideInVertically(motion.defaultSpatialSpec()) { it } + fadeIn(motion.defaultEffectsSpec()),
            exit = slideOutVertically(motion.defaultSpatialSpec()) { it } + fadeOut(motion.defaultEffectsSpec()) + shrinkVertically(
                tween(delayMillis = 300)
            ),
        ) {
            UndoRemovalBar(
                displayName = lastRemovedName,
                onUndo = onUndoRemove,
                modifier = Modifier.padding(top = 12.dp),
            )
        }
    }
}

@Preview(showBackground = true)
@Composable
private fun AccountsScenePreview() {
    BicoccaTheme(dark = false) {
        AccountsScenePreviewContent()
    }
}

@Preview(
    showBackground = true,
    uiMode = android.content.res.Configuration.UI_MODE_NIGHT_YES,
    backgroundColor = PreviewBgLowest
)
@Composable
private fun AccountsSceneDarkPreview() {
    BicoccaTheme(dark = true) {
        AccountsScenePreviewContent()
    }
}

@Composable
private fun AccountsScenePreviewContent() {
    val account = Account(
        id = AccountId("1"),
        username = "m.rossi@campus.unimib.it",
        displayName = "MARIO ROSSI",
        academic = AcademicIdentity(
            recordUserId = "1",
            personId = 1,
            fiscalCode = "RSSMRA80A01H501U",
            careers = listOf(
                Career(
                    id = CareerId(1),
                    enrollmentTraitId = 1,
                    programId = 1,
                    easyStaffProgramCode = "P01",
                    academicYearEnrollmentId = 1,
                    studentNumber = "123456",
                    description = "Informatica",
//                    academicYear = Instant.now(AppClock.clock).get(ChronoField.YEAR),
                    academicYear = 2026,
                    status = CareerStatus.ACTIVE
                )
            ),
        ),
        learning = LearningIdentity(
            lmsUserId = 1,
            lmsUsername = "m.rossi",
            locale = "it",
            isSiteAdmin = false,
            maxUploadFileSizeBytes = 100,
            storageQuotaBytes = 100
        ),
        createdAt = Instant.now(AppClock.clock),
        lastUsedAt = Instant.now(AppClock.clock),
        lastSyncedAt = Instant.now(AppClock.clock)
    )

    ProvideHapticManager(enabled = true) {
        AccountsScene(
            modifier = Modifier.fillMaxWidth(),
            ordered = listOf(account),
            activeId = account.id,
            photos = emptyMap(),
            pending = null,
            lastRemovedName = "",
            maxListHeight = 600.dp,
            motion = MaterialTheme.motionScheme,
            onOpenDetails = {},
            onOpenSettings = {},
            onSwitchAccount = {},
            onRequestRemove = {},
            onUndoRemove = {},
            onAddAccount = {}
        )
    }
}
