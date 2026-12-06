package it.attendance100.mybicocca.ui.screen.onboarding.component

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material.icons.outlined.LocalLibrary
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialShapes
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.toShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.os.DeviceType
import it.attendance100.mybicocca.core.os.LocalDeviceType
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.core.state.SyncStatus
import it.attendance100.mybicocca.ui.component.modal.ModalSheetController
import it.attendance100.mybicocca.ui.component.modal.PredictiveModalBottomSheet
import it.attendance100.mybicocca.ui.screen.onboarding.AffluencesBookings
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingError
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingTestTags
import it.attendance100.mybicocca.ui.screen.registry.subscreen.library.LibraryPreviewDefaults
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.offset
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.zIndex
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin
import it.attendance100.mybicocca.ui.screen.registry.subscreen.library.component.LibraryLoopingArt
import it.attendance100.mybicocca.ui.screen.registry.subscreen.library.component.LibraryDetailPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.library.state.LibraryLoginFeedback
import it.attendance100.mybicocca.ui.screen.registry.subscreen.library.state.LibraryLoginPhase
import it.attendance100.mybicocca.ui.theme.LocalDarkTheme
import kotlinx.coroutines.delay
import kotlin.time.Duration.Companion.milliseconds
import it.attendance100.mybicocca.ui.screen.registry.subscreen.library.component.LoginPage as LibraryLoginPage

/**
 * Links the student's library bookings; the e-mail link sign-in happens in [AffluencesLoginModalSheet]. The first launch shows the tour mockup; adding an account shows just the service icon.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun AffluencesStepPage(
    applySystemBarPadding: Boolean,
    showTourMedia: Boolean,
    bookings: AffluencesBookings,
    onSignIn: () -> Unit,
    onSkip: () -> Unit,
    onUseAnotherEmail: () -> Unit,
    modifier: Modifier = Modifier,
    finishing: Boolean = false,
) {
    val nothingToLink = bookings == AffluencesBookings.None
    OnboardingUnifiedStepLayout(
        applySystemBarPadding = applySystemBarPadding,
        modifier = modifier,
        hero = {
            if (showTourMedia) {
                AffluencesPreviewScene(deviceType = LocalDeviceType.current)
            } else {
                ServiceIconHero(icon = Icons.Outlined.LocalLibrary, shape = MaterialShapes.SoftBurst.toShape())
            }
        },
        copy = {
            AffluencesStepCopy()
            AnimatedVisibility(visible = nothingToLink, enter = expandVertically() + fadeIn(), exit = shrinkVertically() + fadeOut()) {
                AffluencesNothingToLinkNote(
                    onUseAnotherEmail = onUseAnotherEmail,
                    modifier = Modifier.padding(top = 16.dp),
                )
            }
        },
        bottomActions = {
            // Without bookings there is nothing to sign in to yet, so the step only moves on.
            OnboardingSegmentedActionRow(
                primaryText = stringResource(
                    if (nothingToLink) R.string.onboarding_continue else R.string.onboarding_affluences_open_cta,
                ),
                primaryLeadingIcon = Icons.Outlined.LocalLibrary.takeUnless { nothingToLink },
                primaryLoading = bookings == AffluencesBookings.Checking || finishing,
                primaryTestTag = if (nothingToLink) {
                    OnboardingTestTags.AFFLUENCES_STEP_CONTINUE
                } else {
                    OnboardingTestTags.AFFLUENCES_OPEN_MODAL
                },
                onPrimaryClick = if (nothingToLink) onSkip else onSignIn,
                secondaryText = stringResource(R.string.onboarding_maybe_later).takeUnless { nothingToLink },
                onSecondaryClick = onSkip.takeUnless { nothingToLink },
                secondaryTestTag = OnboardingTestTags.AFFLUENCES_SKIP,
            )
        },
    )
}

@Composable
internal fun AffluencesStepCopy(
    modifier: Modifier = Modifier,
) {
    CenteredServiceStepCopy(
        title = stringResource(R.string.onboarding_affluences_title),
        body = stringResource(R.string.onboarding_affluences_body),
        modifier = modifier,
    )
}

/** Why there is nothing to link yet, and how the first booking will link the account later. */
@Composable
private fun AffluencesNothingToLinkNote(
    onUseAnotherEmail: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    Surface(
        shape = RoundedCornerShape(20.dp),
        color = scheme.surfaceContainerHigh,
        contentColor = scheme.onSurface,
        modifier = modifier
            .fillMaxWidth()
            .widthIn(max = 420.dp)
            .testTag(OnboardingTestTags.AFFLUENCES_NOTHING_TO_LINK),
    ) {
        Column(
            modifier = Modifier.padding(start = 16.dp, end = 12.dp, top = 14.dp, bottom = 6.dp),
        ) {
            Row(
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Icon(
                    imageVector = Icons.Outlined.Info,
                    contentDescription = null,
                    tint = scheme.primary,
                    modifier = Modifier.padding(top = 8.dp).size(20.dp),
                )
                Text(
                    text = stringResource(R.string.onboarding_affluences_nothing_to_link),
                    style = MaterialTheme.typography.bodyMedium,
                    color = scheme.onSurfaceVariant,
                )
            }

            TextButton(
                onClick = {
                    haptic.tap()
                    onUseAnotherEmail()
                },
                contentPadding = PaddingValues(horizontal = 0.dp),
                modifier = Modifier
                    .padding(start = 32.dp)
                    .heightIn(min = 40.dp)
                    .testTag(OnboardingTestTags.AFFLUENCES_STEP_OTHER_EMAIL),
            ) {
                Text(
                    text = stringResource(R.string.onboarding_affluences_booked_elsewhere),
                    fontWeight = FontWeight.SemiBold,
                )
            }
        }
    }
}

private val AffluencesOrbitDrawables = listOf(
    R.drawable.library_art_bookshelf,
    R.drawable.library_art_zone_chair_blue,
    R.drawable.library_art_carrel,
    R.drawable.library_art_zone_chair_green,
    R.drawable.library_art_book_stack,
    R.drawable.library_art_zone_chair_orange,
    R.drawable.library_art_armchair,
)

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun AffluencesPreviewScene(
    modifier: Modifier = Modifier,
    deviceType: DeviceType = LocalDeviceType.current,
) {
    val scheme = MaterialTheme.colorScheme
    val inspection = LocalInspectionMode.current
    val motion = rememberOnboardingFloatMotion()

    // Slow continuous orbital angle so the surrounding library illustrations revolve around the desk.
    val orbitRad = if (inspection) {
        0f
    } else {
        rememberInfiniteTransition(label = "affluences_orbit").animateFloat(
            initialValue = 0f,
            targetValue = (2.0 * PI).toFloat(),
            animationSpec = infiniteRepeatable(
                animation = tween(durationMillis = 28_000, easing = LinearEasing),
                repeatMode = RepeatMode.Restart,
            ),
            label = "affluences_orbit_rad",
        ).value
    }

    BoxWithConstraints(
        modifier = modifier
            .fillMaxSize()
            .padding(horizontal = 4.dp, vertical = 4.dp),
        contentAlignment = Alignment.Center,
    ) {
        val wide = deviceType != DeviceType.Phone || maxWidth >= 420.dp
        val stageSize = if (wide) 348.dp else 316.dp
        val orbitRadius = if (wide) 132.dp else 118.dp
        val itemSize = if (wide) 68.dp else 60.dp
        val deskSize = if (wide) 168.dp else 148.dp

        // Expressive SoftBurst backdrop slowly counter-rotating opposite the clockwise-orbiting items.
        Box(
            modifier = Modifier
                .size(if (wide) 244.dp else 212.dp)
                .onboardingFloatLayer(motion, depth = -0.45f, spinDirection = -1f, driftDp = 3f, perspectiveTiltDegrees = 3f)
                .clip(MaterialShapes.SoftBurst.toShape())
                .background(scheme.tertiaryContainer.copy(alpha = 0.28f)),
        )

        Box(
            modifier = Modifier.size(stageSize),
            contentAlignment = Alignment.Center,
        ) {
            // Center hero: Animated page-turning study desk.
            LibraryLoopingArt(
                drawable = R.drawable.library_art_desk_page_turn,
                loopMillis = 3_600L,
                modifier = Modifier
                    .size(deskSize)
                    .zIndex(2f)
                    .onboardingFloatLayer(
                        motion = motion,
                        depth = 0.9f,
                        phaseOffset = 1.2f,
                        driftDp = 3.5f,
                        perspectiveTiltDegrees = 7f,
                    ),
            )

            // Evenly spaced ring of library illustrations slowly orbiting and independently breathing.
            val stepRad = (2.0 * PI / AffluencesOrbitDrawables.size).toFloat()
            AffluencesOrbitDrawables.forEachIndexed { index, drawableRes ->
                val angle = (-PI / 2.0).toFloat() + orbitRad + index * stepRad
                val offsetX = orbitRadius * cos(angle)
                val offsetY = orbitRadius * sin(angle)
                val breatheScale = if (inspection) {
                    1f
                } else {
                    1f + 0.11f * sin(motion.phaseRad + index * 1.45f)
                }

                Image(
                    painter = painterResource(drawableRes),
                    contentDescription = null,
                    contentScale = ContentScale.Fit,
                    modifier = Modifier
                        .offset(x = offsetX, y = offsetY)
                        .size(itemSize)
                        .zIndex(if (sin(angle) >= 0f) 3f else 1f)
                        .onboardingFloatLayer(
                            motion = motion,
                            depth = 0.85f + 0.35f * ((sin(angle) + 1f) / 2f),
                            phaseOffset = index * 0.9f,
                            driftDp = 3f,
                            perspectiveTiltDegrees = 6f,
                        )
                        .graphicsLayer {
                            scaleX = breatheScale
                            scaleY = breatheScale
                        },
                )
            }
        }
    }
}

@Composable
internal fun AffluencesLoginModalSheet(
    email: String,
    phase: LibraryLoginPhase,
    feedback: LibraryLoginFeedback?,
    error: OnboardingError?,
    controller: ModalSheetController,
    onSendVerification: () -> Unit,
    onVerifyLink: () -> Unit,
    onDismissFeedback: () -> Unit,
    onResume: () -> Unit,
    onDismissError: () -> Unit,
    onRetry: () -> Unit,
    onSkip: () -> Unit,
    onDismiss: () -> Unit,
    emailEditable: Boolean = false,
    noBookingsEmail: String? = null,
    onEmailChange: (String) -> Unit = {},
    onUseAnotherEmail: () -> Unit = {},
) {
    val locked = phase == LibraryLoginPhase.Sending ||
        phase == LibraryLoginPhase.Verifying ||
        feedback == LibraryLoginFeedback.LoggedIn

    PredictiveModalBottomSheet(
        onDismiss = onDismiss,
        controller = controller,
        gesturesEnabled = !locked,
        confirmDismiss = { !locked },
    ) {
        FormOrError(
            error = error,
            onDismissError = onDismissError,
            onRetry = onRetry,
            onSkip = onSkip,
        ) {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .navigationBarsPadding()
                    .imePadding(),
            ) {
                AnimatedContent(
                    targetState = noBookingsEmail,
                    contentKey = { it != null },
                    transitionSpec = { fadeIn(tween(220, delayMillis = 60)) togetherWith fadeOut(tween(140)) },
                    label = "affluences_sheet_state",
                ) { emptyEmail ->
                    if (emptyEmail != null) {
                        AffluencesNoBookingsPage(
                            email = emptyEmail,
                            onContinue = onSkip,
                            onUseAnotherEmail = onUseAnotherEmail,
                        )
                    } else {
                        LibraryLoginPage(
                            email = email,
                            emailEditable = emailEditable,
                            onEmailChange = onEmailChange,
                            phase = phase,
                            feedback = feedback,
                            onSendEmail = onSendVerification,
                            onResendEmail = onSendVerification,
                            onVerify = onVerifyLink,
                            onFeedbackDismiss = onDismissFeedback,
                            onResume = onResume,
                        )
                    }
                }
            }
        }
    }
}

/**
 * Calm first-time state shown when Affluences answers `not_found`: explains that bookings link
 * after the student's first reservation in Library, with Continue to skip or Use another email.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun AffluencesNoBookingsPage(
    email: String,
    onContinue: () -> Unit,
    onUseAnotherEmail: (() -> Unit)?,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val dark = LocalDarkTheme.current
    val haptic = rememberHapticManager()
    val brandContainer = if (dark) scheme.primaryContainer else scheme.primary
    val brandContent = if (dark) scheme.onPrimaryContainer else scheme.onPrimary

    Column(
        modifier = modifier
            .fillMaxWidth()
            .heightIn(max = 760.dp)
            .testTag(OnboardingTestTags.AFFLUENCES_NO_BOOKINGS_PAGE),
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f, fill = false)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 28.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Spacer(Modifier.height(8.dp))
            Image(
                painter = painterResource(R.drawable.library_art_armchair),
                contentDescription = null,
                contentScale = ContentScale.Fit,
                modifier = Modifier.size(width = 160.dp, height = 120.dp),
            )
            Text(
                text = stringResource(R.string.onboarding_affluences_no_bookings_title),
                style = MaterialTheme.typography.headlineSmallEmphasized,
                color = scheme.onSurface,
                textAlign = TextAlign.Center,
            )
            Text(
                text = stringResource(R.string.onboarding_affluences_no_bookings_body, email),
                style = MaterialTheme.typography.bodyMedium,
                color = scheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
            )
            Spacer(Modifier.height(8.dp))
        }

        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(
                    start = 24.dp,
                    end = 24.dp,
                    top = 8.dp,
                    bottom = if (onUseAnotherEmail != null) 12.dp else 24.dp,
                ),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            Button(
                onClick = {
                    haptic.tap()
                    onContinue()
                },
                shapes = ButtonDefaults.shapes(),
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = ButtonDefaults.MediumContainerHeight)
                    .testTag(OnboardingTestTags.AFFLUENCES_NO_BOOKINGS_CONTINUE),
                contentPadding = ButtonDefaults.MediumContentPadding,
                colors = ButtonDefaults.buttonColors(
                    containerColor = brandContainer,
                    contentColor = brandContent,
                ),
            ) {
                Text(
                    text = stringResource(R.string.onboarding_continue),
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold,
                )
            }

            if (onUseAnotherEmail != null) {
                TextButton(
                    onClick = {
                        haptic.tap()
                        onUseAnotherEmail()
                    },
                    modifier = Modifier
                        .heightIn(min = 48.dp)
                        .testTag(OnboardingTestTags.AFFLUENCES_NO_BOOKINGS_OTHER_EMAIL),
                ) {
                    Text(
                        text = stringResource(R.string.onboarding_affluences_use_another_email),
                        fontWeight = FontWeight.SemiBold,
                    )
                }
            }
        }
    }
}

@OnboardingPartPreviews
@Composable
private fun AffluencesSheetNoBookingsPreview() = OnboardingSheetPreview {
    AffluencesNoBookingsPage(
        email = "m.rossi@campus.unimib.it",
        onContinue = {},
        onUseAnotherEmail = {},
    )
}

@OnboardingPartPreviews
@Composable
private fun AffluencesSheetEnterEmailPreview() = OnboardingSheetPreview {
    LibraryLoginPage(
        email = "m.rossi@campus.unimib.it",
        phase = LibraryLoginPhase.EnterEmail,
        feedback = null,
        onSendEmail = {},
        onResendEmail = {},
        onVerify = {},
        onFeedbackDismiss = {},
        onResume = {},
    )
}

@OnboardingPartPreviews
@Composable
private fun AffluencesSheetAwaitingClickPreview() = OnboardingSheetPreview {
    LibraryLoginPage(
        email = "m.rossi@campus.unimib.it",
        phase = LibraryLoginPhase.AwaitingClick,
        feedback = null,
        onSendEmail = {},
        onResendEmail = {},
        onVerify = {},
        onFeedbackDismiss = {},
        onResume = {},
    )
}

@OnboardingScreenPreviews
@Composable
private fun AffluencesStepPagePreview() {
    OnboardingPreviewTheme {
        AffluencesStepPage(
            applySystemBarPadding = false,
            showTourMedia = true,
            bookings = AffluencesBookings.Unknown,
            onSignIn = {},
            onSkip = {},
            onUseAnotherEmail = {},
        )
    }
}

/** While Affluences is asked whether the address has bookings. */
@OnboardingScreenPreviews
@Composable
private fun AffluencesStepPageCheckingPreview() {
    OnboardingPreviewTheme {
        AffluencesStepPage(
            applySystemBarPadding = false,
            showTourMedia = true,
            bookings = AffluencesBookings.Checking,
            onSignIn = {},
            onSkip = {},
            onUseAnotherEmail = {},
        )
    }
}

/** Most students: no bookings yet, so only Continue and the note on how linking happens later. */
@OnboardingScreenPreviews
@Composable
private fun AffluencesStepPageNothingToLinkPreview() {
    OnboardingPreviewTheme {
        AffluencesStepPage(
            applySystemBarPadding = false,
            showTourMedia = true,
            bookings = AffluencesBookings.None,
            onSignIn = {},
            onSkip = {},
            onUseAnotherEmail = {},
        )
    }
}

/** The add-account flow shows the service icon instead of the tour mockup. */
@OnboardingScreenPreviews
@Composable
private fun AffluencesStepPageAddAccountPreview() {
    OnboardingPreviewTheme {
        AffluencesStepPage(
            applySystemBarPadding = false,
            showTourMedia = false,
            bookings = AffluencesBookings.Unknown,
            onSignIn = {},
            onSkip = {},
            onUseAnotherEmail = {},
        )
    }
}
