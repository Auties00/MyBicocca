package it.attendance100.mybicocca.ui.screen.account.subscreen.accountSwitcher.component

import androidx.compose.animation.ExperimentalSharedTransitionApi
import androidx.compose.animation.SharedTransitionScope
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.wrapContentWidth
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RadioButton
import androidx.compose.material3.RadioButtonDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.domain.model.account.AcademicIdentity
import it.attendance100.mybicocca.domain.model.account.Account
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.account.LearningIdentity
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.CareerStatus
import it.attendance100.mybicocca.domain.model.elearning.course.CourseLevel
import it.attendance100.mybicocca.ui.component.modal.SheetMotion
import it.attendance100.mybicocca.ui.navigation.transitions.SharedElementKey
import it.attendance100.mybicocca.ui.navigation.transitions.bicoccaSharedBounds
import it.attendance100.mybicocca.ui.screen.profile.ProfileHeroBoundsTransform
import it.attendance100.mybicocca.ui.theme.BicoccaTheme
import it.attendance100.mybicocca.ui.theme.PreviewBgDark
import java.io.File
import java.time.Instant

private val CardShape = RoundedCornerShape(28.dp)

/**
 * One account in the switcher roster: avatar, display name and username.
 *
 * Active = filled chip on `surfaceContainerHigh` with a chevron, since tapping it opens the
 * Profile; inactive = the modal's own background color (`surfaceContainerLow`) with a hairline
 * `outlineVariant` border and an empty radio dot, since tapping it switches to that account. Both
 * halves animate together when the active selection swaps so the colors keep up with the list's
 * placement slide.
 */
@OptIn(ExperimentalSharedTransitionApi::class)
@Composable
fun ProfileCard(
    account: Account,
    isActive: Boolean,
    photo: File?,
    onOpenDetails: () -> Unit,
    onSwitchAccount: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val haptic = rememberHapticManager()
    val scheme = MaterialTheme.colorScheme
    val motion = MaterialTheme.motionScheme
    val openProfile = stringResource(R.string.account_switcher_open_profile)

    val containerColor by animateColorAsState(
        targetValue = if (isActive) scheme.surfaceContainerHigh else scheme.surfaceContainerLow,
        animationSpec = motion.defaultEffectsSpec(),
        label = "ProfileCardContainer",
    )
    val borderColor by animateColorAsState(
        targetValue = if (isActive) Color.Transparent else scheme.outlineVariant,
        animationSpec = motion.defaultEffectsSpec(),
        label = "ProfileCardBorder",
    )
    val elevation by animateDpAsState(
        targetValue = if (isActive) 3.dp else 0.dp,
        animationSpec = motion.defaultEffectsSpec(),
        label = "ProfileCardElevation",
    )

    val heroModifier = if (isActive) {
        Modifier.bicoccaSharedBounds(
            key = SharedElementKey.ProfileHeroCard(account.id),
            enter = fadeIn(tween(240, delayMillis = 80, easing = SheetMotion.HeroExpandEasing)),
            exit = fadeOut(tween(150)),
            resizeMode = SharedTransitionScope.ResizeMode.scaleToBounds(ContentScale.FillWidth, Alignment.Center),
            zIndexInOverlay = 1f,
            clipShape = RoundedCornerShape(24.dp),
            boundsTransform = ProfileHeroBoundsTransform,
        )
    } else {
        Modifier
    }

    Surface(
        onClick = {
            haptic.tap()
            if (isActive) onOpenDetails() else onSwitchAccount()
        },
        shape = CardShape,
        color = containerColor,
        border = BorderStroke(width = 1.dp, color = borderColor),
        tonalElevation = elevation,
        modifier = modifier
            .fillMaxWidth()
            .then(heroModifier)
            .then(if (isActive) Modifier.semantics { onClick(label = openProfile, action = null) } else Modifier),
    ) {
        Box(modifier = Modifier.padding(horizontal = 16.dp, vertical = 16.dp)) {
            ProfileHeader(account = account, isActive = isActive, photo = photo)
        }
    }
}

/**
 * Avatar (slightly larger when active), display name and username, then the trailing affordance:
 * the chevron to the Profile on the active account, a non-interactive empty radio dot ("switch to
 * me") on the others, since the whole card handles the click.
 */
@OptIn(ExperimentalSharedTransitionApi::class)
@Composable
private fun ProfileHeader(
    account: Account,
    isActive: Boolean,
    photo: File?,
) {
    val scheme = MaterialTheme.colorScheme
    val motion = MaterialTheme.motionScheme
    val avatarSize by animateDpAsState(
        targetValue = if (isActive) 56.dp else 48.dp,
        animationSpec = motion.defaultSpatialSpec(),
        label = "ProfileAvatarSize",
    )
    val nameHeroModifier = if (isActive) {
        Modifier.bicoccaSharedBounds(
            key = SharedElementKey.ProfileHeroName(account.id),
            enter = fadeIn(tween(260, delayMillis = 60, easing = SheetMotion.HeroExpandEasing)),
            exit = fadeOut(tween(180)),
            resizeMode = SharedTransitionScope.ResizeMode.scaleToBounds(ContentScale.FillWidth, Alignment.CenterStart),
            zIndexInOverlay = 3f,
            boundsTransform = ProfileHeroBoundsTransform,
        )
    } else {
        Modifier
    }
    Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        AccountAvatar(photo = photo, size = avatarSize)
        Column(modifier = Modifier.weight(1f)) {
            Text(
                text = account.displayName,
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.SemiBold,
                color = scheme.onSurface,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier
                    .wrapContentWidth(Alignment.Start)
                    .then(nameHeroModifier),
            )
            Text(
                text = account.username,
                style = MaterialTheme.typography.bodySmall,
                color = scheme.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        if (isActive) {
            Icon(
                imageVector = Icons.AutoMirrored.Outlined.KeyboardArrowRight,
                contentDescription = null,
                tint = scheme.onSurfaceVariant,
            )
        } else {
            RadioButton(
                selected = false,
                onClick = null,
                colors = RadioButtonDefaults.colors(
                    unselectedColor = scheme.outline,
                ),
            )
        }
    }
}

/**
 * Leading degree-level badge of a career tile: the short code ("L", "LM", "D") in a fixed-size
 * pip, so it sits in the same place whatever the title's length, read out as the full level name.
 */
@Composable
fun LevelPip(level: CourseLevel, active: Boolean) {
    val scheme = MaterialTheme.colorScheme
    val fullName = stringResource(
        when (level) {
            CourseLevel.Bachelor -> R.string.elearning_course_level_bachelor
            CourseLevel.Master -> R.string.elearning_course_level_master
            CourseLevel.Doctorate -> R.string.elearning_course_level_doctorate
        }
    )
    Surface(
        shape = RoundedCornerShape(10.dp),
        color = if (active) scheme.onPrimaryContainer.copy(alpha = 0.16f) else scheme.surfaceContainerHighest,
        modifier = Modifier
            .size(36.dp)
            .clearAndSetSemantics { contentDescription = fullName },
    ) {
        Box(contentAlignment = Alignment.Center) {
            Text(
                text = stringResource(
                    when (level) {
                        CourseLevel.Bachelor -> R.string.elearning_course_level_bachelor_short
                        CourseLevel.Master -> R.string.elearning_course_level_master_short
                        CourseLevel.Doctorate -> R.string.elearning_course_level_doctorate_short
                    }
                ),
                style = MaterialTheme.typography.labelLarge,
                fontWeight = FontWeight.SemiBold,
                color = if (active) scheme.onPrimaryContainer else scheme.onSurfaceVariant,
                maxLines = 1,
            )
        }
    }
}

private val SampleAccount = Account(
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
                academicYear = 2026,
                status = CareerStatus.ACTIVE,
            ),
        ),
    ),
    learning = LearningIdentity(
        lmsUserId = 1,
        lmsUsername = "m.rossi",
        locale = "it",
        isSiteAdmin = false,
        maxUploadFileSizeBytes = 100,
        storageQuotaBytes = 100,
    ),
    createdAt = Instant.now(AppClock.clock),
    lastUsedAt = Instant.now(AppClock.clock),
    lastSyncedAt = Instant.now(AppClock.clock),
)

@Preview(
    showBackground = true,
    uiMode = android.content.res.Configuration.UI_MODE_NIGHT_YES,
    backgroundColor = PreviewBgDark
)
@Composable
private fun ProfileCardActivePreview() {
    BicoccaTheme(dark = true) {
        ProfileCard(
            account = SampleAccount,
            isActive = true,
            photo = null,
            onOpenDetails = {},
            onSwitchAccount = {},
            modifier = Modifier.padding(16.dp),
        )
    }
}

@Preview(
    showBackground = true,
    uiMode = android.content.res.Configuration.UI_MODE_NIGHT_YES,
    backgroundColor = PreviewBgDark,
)
@Composable
private fun ProfileCardInactiveDarkPreview() {
    BicoccaTheme(dark = true) {
        ProfileCard(
            account = SampleAccount,
            isActive = false,
            photo = null,
            onOpenDetails = {},
            onSwitchAccount = {},
            modifier = Modifier.padding(16.dp),
        )
    }
}
