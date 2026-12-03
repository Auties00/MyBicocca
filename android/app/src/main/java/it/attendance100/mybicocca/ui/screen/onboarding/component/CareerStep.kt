package it.attendance100.mybicocca.ui.screen.onboarding.component

import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowForward
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.HourglassEmpty
import androidx.compose.material.icons.filled.Pause
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.CareerStatus
import it.attendance100.mybicocca.domain.model.career.isOpen
import it.attendance100.mybicocca.domain.model.elearning.course.CourseLevel
import it.attendance100.mybicocca.ui.screen.account.subscreen.accountSwitcher.component.LevelPip
import it.attendance100.mybicocca.ui.screen.courseselection.courseYearLabel
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingTestTags

private val GroupShape = RoundedCornerShape(28.dp)
private val TileShape = RoundedCornerShape(18.dp)

/**
 * The student picks the career the account works in. The careers are laid out like the account
 * switcher's, as tiles in a container, open ones above the closed ones; with both kinds each gets
 * its own titled container. The active career with the latest enrolment starts selected, so an
 * account with one career only confirms, and the copy says so instead of asking for a choice.
 */
@Composable
internal fun CareerStepPage(
    careers: List<Career>,
    selectedCareerId: CareerId?,
    applySystemBarPadding: Boolean,
    onSelect: (CareerId) -> Unit,
    onContinue: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val (open, closed) = remember(careers) { careers.partition { it.status.isOpen } }
    val single = careers.size == 1
    val titled = open.isNotEmpty() && closed.isNotEmpty()
    OnboardingListStepLayout(
        applySystemBarPadding = applySystemBarPadding,
        title = stringResource(if (single) R.string.onboarding_career_single_title else R.string.onboarding_career_title),
        body = stringResource(if (single) R.string.onboarding_career_single_body else R.string.onboarding_career_body),
        modifier = modifier,
        bottomActions = {
            OnboardingSegmentedActionRow(
                primaryText = stringResource(R.string.onboarding_continue),
                primaryLeadingIcon = Icons.AutoMirrored.Rounded.ArrowForward,
                primaryEnabled = selectedCareerId != null,
                primaryTestTag = OnboardingTestTags.CAREER_CONTINUE,
                onPrimaryClick = onContinue,
            )
        },
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp)
                .padding(bottom = 12.dp)
                .selectableGroup(),
        ) {
            CareerGroup(
                title = stringResource(R.string.onboarding_career_open).takeIf { titled },
                careers = open,
                selectedCareerId = selectedCareerId,
                onSelect = onSelect,
            )
            if (titled) Spacer(Modifier.height(8.dp))
            CareerGroup(
                title = stringResource(R.string.onboarding_career_closed).takeIf { titled },
                careers = closed,
                selectedCareerId = selectedCareerId,
                onSelect = onSelect,
            )
        }
    }
}

/** The careers of one kind in their container, under [title] when the step lists both kinds. */
@Composable
private fun CareerGroup(
    title: String?,
    careers: List<Career>,
    selectedCareerId: CareerId?,
    onSelect: (CareerId) -> Unit,
) {
    if (careers.isEmpty()) return
    val scheme = MaterialTheme.colorScheme
    if (title != null) {
        Text(
            text = title,
            style = MaterialTheme.typography.titleSmall,
            fontWeight = FontWeight.SemiBold,
            color = scheme.primary,
            modifier = Modifier
                .padding(horizontal = 4.dp, vertical = 10.dp)
                .semantics { heading() },
        )
    }
    Surface(
        shape = GroupShape,
        color = scheme.surfaceContainerHigh,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(
            modifier = Modifier.padding(12.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            careers.forEach { career ->
                CareerTile(
                    career = career,
                    selected = career.id == selectedCareerId,
                    onClick = { onSelect(career.id) },
                    modifier = Modifier.testTag(OnboardingTestTags.career(career.id.value)),
                )
            }
        }
    }
}

/**
 * One career to pick, in the colours of the account switcher's career tile. It carries more than
 * that tile, since here careers have to be told apart: the programme over its level, code and
 * year of course, the matricola and enrolment year, and the status in words.
 */
@Composable
private fun CareerTile(
    career: Career,
    selected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val haptic = rememberHapticManager()
    val scheme = MaterialTheme.colorScheme
    val effects = MaterialTheme.motionScheme.defaultEffectsSpec<Color>()
    val container by animateColorAsState(
        targetValue = if (selected) scheme.primaryContainer else scheme.surfaceContainerLow,
        animationSpec = effects,
        label = "CareerTileContainer",
    )
    val titleColor = when {
        selected -> scheme.onPrimaryContainer
        career.status.isOpen -> scheme.onSurface
        else -> scheme.onSurfaceVariant
    }
    val supportColor = if (selected) scheme.onPrimaryContainer else scheme.onSurfaceVariant
    val programme = listOfNotNull(
        career.level?.let { stringResource(it.nameRes) },
        career.easyStaffProgramCode?.takeIf { it.isNotBlank() },
        career.courseYear?.takeIf { it > 0 }?.let { courseYearLabel(it) },
    ).joinToString(" · ")

    Surface(
        selected = selected,
        onClick = { haptic.tap(); onClick() },
        shape = TileShape,
        color = container,
        modifier = modifier
            .fillMaxWidth()
            .semantics { role = Role.RadioButton },
    ) {
        Row(
            modifier = Modifier.padding(start = 16.dp, end = 14.dp, top = 14.dp, bottom = 14.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            // The level is spelled out in the text beside it, so the pip stays out of TalkBack.
            career.level?.let { level ->
                Box(Modifier.clearAndSetSemantics {}) { LevelPip(level = level, active = selected) }
            }
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = career.description.ifEmpty {
                        stringResource(R.string.account_career_fallback, career.id.value)
                    },
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.SemiBold,
                    color = titleColor,
                    maxLines = 3,
                    overflow = TextOverflow.Ellipsis,
                )
                if (programme.isNotEmpty()) {
                    Text(
                        text = programme,
                        style = MaterialTheme.typography.bodySmall,
                        color = supportColor,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
                Text(
                    text = stringResource(R.string.account_matricola_year, career.studentNumber, career.academicYear),
                    style = MaterialTheme.typography.bodySmall,
                    color = supportColor,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                if (career.status != CareerStatus.OTHER) {
                    Spacer(Modifier.height(8.dp))
                    CareerStatusChip(status = career.status, selected = selected)
                }
            }
            // Always laid out, so picking a career never reflows its text.
            Box(modifier = Modifier.size(24.dp)) {
                if (selected) {
                    Icon(
                        imageVector = Icons.Default.Check,
                        contentDescription = null,
                        tint = scheme.onPrimaryContainer,
                    )
                }
            }
        }
    }
}

/** The status in words beside the glyph the account switcher shows alone; an active career gets a dot. */
@Composable
private fun CareerStatusChip(status: CareerStatus, selected: Boolean) {
    val scheme = MaterialTheme.colorScheme
    val content = if (selected) scheme.onPrimaryContainer else scheme.onSurfaceVariant
    Surface(
        shape = CircleShape,
        color = if (selected) scheme.onPrimaryContainer.copy(alpha = 0.16f) else scheme.surfaceContainerHighest,
    ) {
        Row(
            modifier = Modifier.padding(start = 8.dp, end = 10.dp, top = 3.dp, bottom = 3.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            val glyph = Modifier.size(14.dp)
            when (status) {
                CareerStatus.ACTIVE -> Box(glyph, contentAlignment = Alignment.Center) {
                    Box(
                        Modifier
                            .size(8.dp)
                            .background(if (selected) content else scheme.primary, CircleShape),
                    )
                }
                CareerStatus.SUSPENDED -> Icon(Icons.Default.Pause, null, glyph, content)
                CareerStatus.PROVISIONAL -> Icon(Icons.Default.HourglassEmpty, null, glyph, content)
                CareerStatus.INTERRUPTED -> Icon(painterResource(R.drawable.arrow_cool_down_24px), null, glyph, content)
                CareerStatus.GRADUATED -> Icon(painterResource(R.drawable.award_star_ribbon_24px), null, glyph, content)
                CareerStatus.OTHER -> {}
            }
            Text(
                text = stringResource(status.labelRes),
                style = MaterialTheme.typography.labelMedium,
                color = content,
                maxLines = 1,
            )
        }
    }
}

private val CourseLevel.nameRes: Int
    get() = when (this) {
        CourseLevel.Bachelor -> R.string.elearning_course_level_bachelor
        CourseLevel.Master -> R.string.elearning_course_level_master
        CourseLevel.Doctorate -> R.string.elearning_course_level_doctorate
    }

private val CareerStatus.labelRes: Int
    get() = when (this) {
        CareerStatus.ACTIVE -> R.string.enrollment_status_active
        CareerStatus.SUSPENDED -> R.string.enrollment_status_suspended
        CareerStatus.PROVISIONAL -> R.string.account_career_status_provisional
        CareerStatus.GRADUATED -> R.string.account_career_status_graduated
        CareerStatus.INTERRUPTED -> R.string.account_career_status_interrupted
        CareerStatus.OTHER -> R.string.enrollment_status_unknown
    }

internal val PreviewCareers = listOf(
    Career(
        id = CareerId(2L),
        enrollmentTraitId = 20L,
        programId = 200L,
        easyStaffProgramCode = "F1802Q",
        academicYearEnrollmentId = 2026L,
        studentNumber = "912345",
        description = "INFORMATICA",
        academicYear = 2026,
        status = CareerStatus.ACTIVE,
        level = CourseLevel.Master,
        courseYear = 1,
    ),
    Career(
        id = CareerId(1L),
        enrollmentTraitId = 10L,
        programId = 100L,
        easyStaffProgramCode = "E3101Q",
        academicYearEnrollmentId = 2025L,
        studentNumber = "876543",
        description = "INFORMATICA",
        academicYear = 2023,
        status = CareerStatus.GRADUATED,
        level = CourseLevel.Bachelor,
        courseYear = 3,
    ),
)

@OnboardingScreenPreviews
@Composable
private fun CareerStepPagePreview() {
    OnboardingPreviewTheme {
        CareerStepPage(
            careers = PreviewCareers,
            selectedCareerId = CareerId(2L),
            applySystemBarPadding = false,
            onSelect = {},
            onContinue = {},
        )
    }
}

@OnboardingScreenPreviews
@Composable
private fun CareerStepPageSinglePreview() {
    OnboardingPreviewTheme {
        CareerStepPage(
            careers = PreviewCareers.take(1),
            selectedCareerId = CareerId(2L),
            applySystemBarPadding = false,
            onSelect = {},
            onContinue = {},
        )
    }
}
