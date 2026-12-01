package it.attendance100.mybicocca.ui.screen.onboarding.component

import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.os.DeviceType
import it.attendance100.mybicocca.core.os.LocalDeviceType
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.core.state.SyncStatus
import it.attendance100.mybicocca.ui.component.modal.ModalSheetController
import it.attendance100.mybicocca.ui.component.modal.PredictiveModalBottomSheet
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingError
import it.attendance100.mybicocca.ui.screen.onboarding.ServiceConnectionState
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component.MensaFoodCatalogPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component.MensaLoginPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component.MensaPreviewData
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component.MensaSignUpRoute
import kotlinx.coroutines.delay
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingTestTags
import androidx.compose.material3.MaterialShapes
import androidx.compose.material3.toShape
import androidx.compose.material.icons.outlined.Restaurant
import androidx.compose.material.icons.outlined.Restaurant

/**
 * Connects the Fresh & Natural canteen account; sign-in and sign-up happen in [MensaLoginModalSheet]. The first launch shows the tour mockup; adding an account shows just the service icon.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun MensaStepPage(
    applySystemBarPadding: Boolean,
    showTourMedia: Boolean,
    onSignIn: () -> Unit,
    onSkip: () -> Unit,
    modifier: Modifier = Modifier,
) {
    OnboardingUnifiedStepLayout(
        applySystemBarPadding = applySystemBarPadding,
        modifier = modifier,
        hero = {
            if (showTourMedia) {
                MensaPreviewScene(deviceType = LocalDeviceType.current)
            } else {
                ServiceIconHero(icon = Icons.Outlined.Restaurant, shape = MaterialShapes.Sunny.toShape())
            }
        },
        copy = { MensaStepCopy() },
        bottomActions = {
            OnboardingSegmentedActionRow(
                primaryText = stringResource(R.string.onboarding_mensa_open_cta),
                primaryLeadingIcon = Icons.Outlined.Restaurant,
                primaryTestTag = OnboardingTestTags.MENSA_OPEN_MODAL,
                onPrimaryClick = onSignIn,
                secondaryText = stringResource(R.string.onboarding_maybe_later),
                onSecondaryClick = onSkip,
                secondaryTestTag = OnboardingTestTags.MENSA_SKIP,
            )
        },
    )
}

@Composable
internal fun MensaStepCopy(
    modifier: Modifier = Modifier,
) {
    CenteredServiceStepCopy(
        title = stringResource(R.string.onboarding_mensa_title),
        body = stringResource(R.string.onboarding_mensa_body),
        modifier = modifier,
    )
}

@Composable
internal fun MensaPreviewScene(
    modifier: Modifier = Modifier,
    deviceType: DeviceType = LocalDeviceType.current,
) {
    val scrollState = rememberScrollState()
    var favouriteIds by remember { mutableStateOf(setOf(MensaPreviewData.containsDish.id)) }

    LaunchedEffect(Unit) {
        while (true) {
            delay(1600L)
            if (scrollState.maxValue > 0) {
                scrollState.animateScrollTo(
                    value = (scrollState.maxValue * 0.55f).toInt(),
                    animationSpec = tween(durationMillis = 1500, easing = FastOutSlowInEasing),
                )
            }
            delay(800L)
            favouriteIds = setOf(MensaPreviewData.containsDish.id, MensaPreviewData.plainDish.id)
            delay(1400L)
            scrollState.animateScrollTo(
                value = 0,
                animationSpec = tween(durationMillis = 1300, easing = FastOutSlowInEasing),
            )
            favouriteIds = setOf(MensaPreviewData.containsDish.id)
        }
    }

    OnboardingDeviceFrame(deviceType = deviceType, modifier = modifier) {
        VirtualDeviceViewport(deviceType = deviceType) {
            PreviewSubPageShell(
                title = stringResource(R.string.mensa_catalog_title),
            ) {
                Spacer(Modifier.height(8.dp))
                MensaFoodCatalogPage(
                    catalog = Loadable.Loaded(MensaPreviewData.dishes),
                    status = SyncStatus.Idle,
                    eligibility = MensaPreviewData.eligibility,
                    allergenPreferences = MensaPreviewData.glutenSelected,
                    onOpenDishes = { _, _ -> },
                    onRetry = {},
                    scrollState = scrollState,
                    favouriteIds = favouriteIds,
                    onToggleFavourite = {},
                    modifier = Modifier.fillMaxSize(),
                )
            }
        }
    }
}

// Each step's hero on its own, at the size the phone layout gives it.

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun MensaLoginModalSheet(
    initialEmail: String,
    connectionState: ServiceConnectionState,
    error: OnboardingError?,
    controller: ModalSheetController,
    onLogin: (email: String, password: String) -> Unit,
    onDismissError: () -> Unit,
    onDismiss: () -> Unit,
) {
    val loading = connectionState == ServiceConnectionState.Loading

    PredictiveModalBottomSheet(
        onDismiss = onDismiss,
        controller = controller,
        gesturesEnabled = !loading,
        confirmDismiss = { !loading },
    ) {
        FormOrError(
            error = error,
            onDismissError = onDismissError,
            onRetry = onDismissError,
        ) {
            MensaLoginSheetBody(initialEmail = initialEmail, loading = loading, onLogin = onLogin)
        }
    }
}

/** The Fresh & Natural sheet's login page, which can switch to the in-app sign-up form. */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun MensaLoginSheetBody(
    initialEmail: String,
    loading: Boolean,
    onLogin: (email: String, password: String) -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    var showSignUp by rememberSaveable { mutableStateOf(false) }
    var prefillEmail by rememberSaveable(initialEmail) { mutableStateOf(initialEmail) }

    BackHandler(enabled = showSignUp && !loading) {
        showSignUp = false
    }

    Box(
        modifier = Modifier
            .fillMaxWidth()
            .navigationBarsPadding()
            .imePadding(),
    ) {
        Column(modifier = Modifier.fillMaxWidth()) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(
                        start = if (showSignUp) 10.dp else 24.dp,
                        end = 24.dp,
                        top = 4.dp,
                        bottom = 12.dp,
                    ),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                if (showSignUp) {
                    IconButton(
                        onClick = {
                            haptic.tap()
                            showSignUp = false
                        },
                        enabled = !loading,
                    ) {
                        Icon(
                            imageVector = Icons.AutoMirrored.Outlined.ArrowBack,
                            contentDescription = stringResource(R.string.onboarding_back),
                            tint = scheme.onSurface,
                        )
                    }
                }
                // Centred over the login page's centred illustration; the sign-up form
                // below is left-aligned and has a back button, so it keeps a start header.
                Column(
                    modifier = Modifier.weight(1f),
                    horizontalAlignment = if (showSignUp) Alignment.Start else Alignment.CenterHorizontally,
                ) {
                    Text(
                        text = if (showSignUp) {
                            stringResource(R.string.mensa_login_new_account)
                        } else {
                            stringResource(R.string.mensa_login_title)
                        },
                        style = MaterialTheme.typography.titleLargeEmphasized,
                        fontWeight = FontWeight.Bold,
                        color = scheme.onSurface,
                    )
                    Text(
                        text = stringResource(R.string.mensa_register_subtitle),
                        style = MaterialTheme.typography.bodySmall,
                        color = scheme.onSurfaceVariant,
                    )
                }
            }

            AnimatedContent(
                targetState = showSignUp,
                transitionSpec = { fadeIn(tween(220)) togetherWith fadeOut(tween(160)) },
                label = "mensa_modal_mode",
            ) { signingUp ->
                if (signingUp) {
                    MensaSignUpRoute(
                        initialEmail = prefillEmail,
                        onActivated = { account ->
                            if (account != null) {
                                prefillEmail = account.email
                                showSignUp = false
                                onLogin(account.email, account.password)
                            } else {
                                showSignUp = false
                            }
                        },
                    )
                } else {
                    MensaLoginPage(
                        submitting = loading,
                        onLogin = onLogin,
                        onCreateAccount = { showSignUp = true },
                        initialEmail = prefillEmail,
                    )
                }
            }
        }
    }
}

@OnboardingPartPreviews
@Composable
private fun MensaSheetPreview() = OnboardingSheetPreview {
    MensaLoginSheetBody(initialEmail = "m.rossi@campus.unimib.it", loading = false, onLogin = { _, _ -> })
}

@OnboardingScreenPreviews
@Composable
private fun MensaStepPagePreview() {
    OnboardingPreviewTheme {
        MensaStepPage(applySystemBarPadding = false, showTourMedia = true, onSignIn = {}, onSkip = {})
    }
}

/** The add-account flow shows the service icon instead of the tour mockup. */
@OnboardingScreenPreviews
@Composable
private fun MensaStepPageAddAccountPreview() {
    OnboardingPreviewTheme {
        MensaStepPage(applySystemBarPadding = false, showTourMedia = false, onSignIn = {}, onSkip = {})
    }
}
