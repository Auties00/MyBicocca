package it.attendance100.mybicocca.ui.screen.account.subscreen.accountSwitcher

import android.annotation.SuppressLint
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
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
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import it.attendance100.mybicocca.core.resources.R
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
import it.attendance100.mybicocca.ui.component.modal.holdSheetBelowTitle
import it.attendance100.mybicocca.ui.component.modal.LocalSheetDismissControl
import it.attendance100.mybicocca.ui.component.modal.SheetContainerStyle
import it.attendance100.mybicocca.ui.component.modal.SheetHeight
import it.attendance100.mybicocca.ui.component.modal.SheetMotion
import it.attendance100.mybicocca.ui.navigation.route.SheetRoute
import it.attendance100.mybicocca.ui.navigation.transitions.LocalAnimatedContentScope
import it.attendance100.mybicocca.ui.screen.account.AccountViewModel
import it.attendance100.mybicocca.ui.screen.account.subscreen.accountSwitcher.component.AddAccountCard
import it.attendance100.mybicocca.ui.screen.account.subscreen.accountSwitcher.component.ProfileCard
import it.attendance100.mybicocca.ui.screen.account.subscreen.accountSwitcher.component.RemoveSwipeBackground
import it.attendance100.mybicocca.ui.screen.account.subscreen.accountSwitcher.component.SwipeToRemoveBox
import it.attendance100.mybicocca.ui.theme.BicoccaTheme
import it.attendance100.mybicocca.ui.theme.PreviewBgLowest
import java.io.File
import java.time.Instant

private val CardShape = RoundedCornerShape(28.dp)
private const val ADD_ACCOUNT_KEY = "__add_account__"

/**
 * Container look of the account switcher sheet ([SheetRoute.AccountSwitcher]): rounded corners and
 * wrap-content height so it sizes tightly to the account roster before expanding smoothly into
 * [SheetRoute.Profile].
 */
val AccountSwitcherSheetStyle = SheetContainerStyle(
    shape = RoundedCornerShape(topStart = 32.dp, topEnd = 32.dp),
    height = SheetHeight.WrapContent,
    inlineDragHandle = true,
)

/**
 * The account switcher sheet page: the roster of stored accounts. Tapping the active account's
 * card expands this modal into the Profile modal ([onOpenProfile]) with a hero transition; the
 * add-account tile leaves the app for the onboarding of another account ([onAddAccount]) after
 * closing the sheet.
 */
@SuppressLint("ConfigurationScreenWidthHeight")
@Composable
fun AccountSwitcherPage(
    onOpenProfile: () -> Unit,
    onOpenSettings: () -> Unit,
    onAddAccount: () -> Unit,
    viewModel: AccountViewModel = hiltViewModel(),
    showHeader: Boolean = true,
) {
    val accounts by viewModel.accounts.collectAsStateWithLifecycle()
    val active by viewModel.activeAccount.collectAsStateWithLifecycle()
    val photos by viewModel.photos.collectAsStateWithLifecycle()

    val motion = MaterialTheme.motionScheme
    val control = LocalSheetDismissControl.current

    LaunchedEffect(viewModel) { viewModel.loadMissingPhotos() }

    val activeId = active?.id
    val ordered = remember(accounts, activeId) {
        accounts.sortedByDescending { it.id == activeId }
    }

    val maxListHeight = LocalConfiguration.current.screenHeightDp.dp * 0.68f

    AccountsScene(
        modifier = Modifier
            .padding(horizontal = 16.dp)
            .fillMaxWidth()
            .wrapContentHeight(),
        ordered = ordered,
        activeId = activeId,
        photos = photos,
        maxListHeight = maxListHeight,
        motion = motion,
        onOpenDetails = onOpenProfile,
        onOpenSettings = { control?.dismiss(); onOpenSettings() },
        onSwitchAccount = { viewModel.switchAccount(it) },
        onRemoveAccount = { viewModel.signOut(it.id) },
        onAddAccount = { control?.dismiss(); onAddAccount() },
        showHeader = showHeader,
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
fun AccountsScene(
    modifier: Modifier,
    ordered: List<Account>,
    activeId: AccountId?,
    photos: Map<AccountId, File?>,
    maxListHeight: Dp,
    motion: MotionScheme,
    onOpenDetails: () -> Unit,
    onOpenSettings: () -> Unit,
    onSwitchAccount: (AccountId) -> Unit,
    onRemoveAccount: (Account) -> Unit,
    onAddAccount: () -> Unit,
    showHeader: Boolean = true,
) {
    val animatedScope = LocalAnimatedContentScope.current
    val nonHeroTransitionModifier = if (animatedScope != null) {
        with(animatedScope) {
            Modifier.animateEnterExit(
                enter = fadeIn(tween(260, delayMillis = 80, easing = SheetMotion.HeroExpandEasing)) +
                    slideInVertically(tween(340, delayMillis = 60, easing = SheetMotion.HeroExpandEasing)) { it / 3 },
                exit = fadeOut(tween(150)) +
                    slideOutVertically(tween(220)) { it / 3 },
            )
        }
    } else {
        Modifier
    }

    Column(
        modifier = modifier
            .testTag(AccountSwitcherTestTags.ROSTER)
            .padding(top = if (showHeader) 8.dp else 4.dp, bottom = 24.dp),
    ) {
        if (showHeader) {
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
        }

        LazyColumn(
            modifier = (if (showHeader) Modifier.holdSheetBelowTitle() else Modifier).heightIn(max = maxListHeight),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            items(ordered, key = { it.id.value }) { account ->
                val isActive = account.id == activeId
                SwipeToRemoveBox(
                    onConfirmRemove = { onRemoveAccount(account) },
                    background = { armed, revealed ->
                        RemoveSwipeBackground(
                            armed = armed,
                            revealed = revealed,
                            shape = CardShape,
                        )
                    },
                    modifier = Modifier
                        .then(if (isActive) Modifier else nonHeroTransitionModifier)
                        .animateItem(
                            fadeInSpec = motion.defaultEffectsSpec(),
                            fadeOutSpec = motion.defaultEffectsSpec(),
                            placementSpec = motion.defaultSpatialSpec(),
                        ),
                ) {
                    ProfileCard(
                        account = account,
                        isActive = isActive,
                        photo = photos[account.id],
                        onOpenDetails = onOpenDetails,
                        onSwitchAccount = { onSwitchAccount(account.id) },
                        modifier = Modifier.testTag(AccountSwitcherTestTags.account(account.id)),
                    )
                }
            }

            item(key = ADD_ACCOUNT_KEY) {
                AddAccountCard(
                    onClick = onAddAccount,
                    modifier = Modifier
                        .then(nonHeroTransitionModifier)
                        .testTag(AccountSwitcherTestTags.ADD_ACCOUNT)
                        .animateItem(
                            placementSpec = motion.defaultSpatialSpec(),
                        ),
                )
            }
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
            maxListHeight = 600.dp,
            motion = MaterialTheme.motionScheme,
            onOpenDetails = {},
            onOpenSettings = {},
            onSwitchAccount = {},
            onRemoveAccount = {},
            onAddAccount = {}
        )
    }
}
