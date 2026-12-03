package it.attendance100.mybicocca.ui.screen.onboarding.component

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowForward
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.CareerStatus
import it.attendance100.mybicocca.domain.model.career.isOpen
import it.attendance100.mybicocca.domain.model.elearning.course.CourseLevel
import it.attendance100.mybicocca.ui.screen.account.subscreen.accountSwitcher.component.CareerSubCard
import it.attendance100.mybicocca.ui.screen.courseselection.courseYearLabel
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingTestTags

/**
 * The student picks the career the account works in. Every career of the account is listed, open
 * ones first and ended ones muted below, as the account switcher shows them, with its degree
 * level, programme name and code, status and year of course; the active career with the latest
 * enrolment starts selected, so an account with one career only confirms.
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
    val scheme = MaterialTheme.colorScheme
    val ordered = remember(careers) { careers.sortedByDescending { it.status.isOpen } }
    OnboardingListStepLayout(
        applySystemBarPadding = applySystemBarPadding,
        title = stringResource(R.string.onboarding_career_title),
        body = stringResource(R.string.onboarding_career_body),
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
                .padding(horizontal = 20.dp),
        ) {
            Surface(
                shape = RoundedCornerShape(28.dp),
                color = scheme.surfaceContainerHigh,
                modifier = Modifier.fillMaxWidth(),
            ) {
                Column(
                    modifier = Modifier
                        .padding(12.dp)
                        .selectableGroup(),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    ordered.forEach { career ->
                        Box(modifier = Modifier.testTag(OnboardingTestTags.career(career.id.value))) {
                            CareerSubCard(
                                career = career,
                                selected = career.id == selectedCareerId,
                                onClick = { onSelect(career.id) },
                                // The programme code and the year of course tell apart two
                                // careers in programmes of the same name.
                                detail = listOfNotNull(
                                    career.easyStaffProgramCode?.takeIf { it.isNotBlank() },
                                    career.courseYear?.takeIf { it > 0 }?.let { courseYearLabel(it) },
                                ).joinToString(" · ").ifEmpty { null },
                            )
                        }
                    }
                }
            }
        }
    }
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
