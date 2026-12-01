package it.attendance100.mybicocca.ui.screen.onboarding.component

import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.os.DeviceType
import it.attendance100.mybicocca.core.os.LocalDeviceType
import it.attendance100.mybicocca.domain.model.elearning.course.CourseFilter
import it.attendance100.mybicocca.domain.model.studyplan.StudyYear
import it.attendance100.mybicocca.ui.navigation.route.ShellTab
import it.attendance100.mybicocca.ui.screen.elearning.component.CardEdition
import it.attendance100.mybicocca.ui.screen.elearning.component.HomeFilterBar
import it.attendance100.mybicocca.ui.screen.elearning.component.NotebookCard
import it.attendance100.mybicocca.ui.screen.elearning.theme.LocalCourseAccentPalette
import it.attendance100.mybicocca.ui.screen.elearning.theme.ProvideCourseAccentPalette
import it.attendance100.mybicocca.ui.screen.elearning.theme.accentFor
import it.attendance100.mybicocca.ui.theme.LocalDarkTheme
import kotlinx.coroutines.delay
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingTestTags
import androidx.compose.material.icons.Icons
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.MaterialShapes
import androidx.compose.material3.toShape
import androidx.compose.material.icons.outlined.PlayCircle
import androidx.compose.material.icons.automirrored.rounded.OpenInNew
import it.attendance100.mybicocca.ui.theme.LocalIsOnline

/**
 * Connects E-Learning through the university's web sign-in in a Custom Tab. The first launch shows the tour mockup; adding an account shows just the service icon.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun ElearningStepPage(
    applySystemBarPadding: Boolean,
    showTourMedia: Boolean,
    loading: Boolean,
    onSignIn: () -> Unit,
    modifier: Modifier = Modifier,
) {
    OnboardingUnifiedStepLayout(
        applySystemBarPadding = applySystemBarPadding,
        modifier = modifier,
        hero = {
            if (showTourMedia) {
                ElearningPreviewScene(deviceType = LocalDeviceType.current)
            } else {
                ServiceIconHero(icon = Icons.Outlined.PlayCircle, shape = MaterialShapes.Clover4Leaf.toShape())
            }
        },
        copy = { ElearningStepCopy() },
        bottomActions = {
            OnboardingSegmentedActionRow(
                primaryText = stringResource(R.string.onboarding_elearning_cta),
                primaryLeadingIcon = Icons.AutoMirrored.Rounded.OpenInNew,
                primaryEnabled = LocalIsOnline.current,
                primaryLoading = loading,
                primaryTestTag = OnboardingTestTags.ELEARNING_LOGIN,
                onPrimaryClick = onSignIn,
            )
        },
    )
}

@Composable
internal fun ElearningStepCopy(
    modifier: Modifier = Modifier,
) {
    CenteredServiceStepCopy(
        title = stringResource(R.string.onboarding_elearning_title),
        body = stringResource(R.string.onboarding_elearning_body),
        modifier = modifier,
    )
}

@Composable
internal fun ElearningPreviewScene(
    modifier: Modifier = Modifier,
    deviceType: DeviceType = LocalDeviceType.current,
) {
    var filter by remember { mutableStateOf<CourseFilter>(CourseFilter.All) }

    LaunchedEffect(Unit) {
        while (true) {
            filter = CourseFilter.All
            delay(2800L)
            filter = CourseFilter.Favourites
            delay(2200L)
        }
    }

    OnboardingDeviceFrame(deviceType = deviceType, modifier = modifier) {
        VirtualDeviceViewport(deviceType = deviceType) {
            PreviewAppShell(
                deviceType = deviceType,
                selectedTab = ShellTab.Elearning,
            ) {
                RealElearningPreviewContent(
                    selectedFilter = filter,
                    autoScroll = true,
                    modifier = Modifier.fillMaxSize(),
                )
            }
        }
    }
}

@Composable
internal fun RealElearningPreviewContent(
    selectedFilter: CourseFilter,
    autoScroll: Boolean,
    modifier: Modifier = Modifier,
) {
    val dark = LocalDarkTheme.current
    val scrollState = rememberScrollState()
    val visibleCourses = remember(selectedFilter) {
        if (selectedFilter == CourseFilter.Favourites) {
            OnboardingDemoFixtures.demoCourses.filter { it.favourite }
        } else {
            OnboardingDemoFixtures.demoCourses
        }
    }

    LaunchedEffect(selectedFilter, autoScroll) {
        scrollState.scrollTo(0)
        if (!autoScroll || selectedFilter != CourseFilter.All) return@LaunchedEffect
        delay(900L)
        if (scrollState.maxValue > 0) {
            scrollState.animateScrollTo(
                value = (scrollState.maxValue * 0.65f).toInt(),
                animationSpec = tween(durationMillis = 1400, easing = FastOutSlowInEasing),
            )
        }
    }

    ProvideCourseAccentPalette(dark = dark) {
        val accentPalette = LocalCourseAccentPalette.current
        Column(modifier = modifier.fillMaxSize()) {
            HomeFilterBar(
                selected = selectedFilter,
                studyYears = listOf(StudyYear(1), StudyYear(2), StudyYear(3)),
                onSelect = {},
            )
            Column(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth()
                    .verticalScroll(scrollState)
                    .padding(horizontal = 16.dp, vertical = 4.dp),
                verticalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                visibleCourses.forEach { course ->
                    val edition = CardEdition(
                        id = course.id,
                        yearLabel = course.year.toString(),
                        accent = accentPalette.accentFor(course.id),
                        academicYear = course.year,
                    )
                    NotebookCard(
                        title = course.title,
                        code = course.code,
                        editions = listOf(edition),
                        activeEditionId = course.id,
                        isFavourite = course.favourite,
                        deadlines = course.deadlines,
                        onClick = {},
                        onSelectEdition = {},
                        onToggleFavourite = {},
                        onDeadlineClick = {},
                    )
                }
                Spacer(Modifier.height(12.dp))
            }
        }
    }
}

@OnboardingScreenPreviews
@Composable
private fun ElearningStepPagePreview() {
    OnboardingPreviewTheme {
        ElearningStepPage(applySystemBarPadding = false, showTourMedia = true, loading = false, onSignIn = {})
    }
}

/** The add-account flow shows the service icon instead of the tour mockup. */
@OnboardingScreenPreviews
@Composable
private fun ElearningStepPageAddAccountPreview() {
    OnboardingPreviewTheme {
        ElearningStepPage(applySystemBarPadding = false, showTourMedia = false, loading = false, onSignIn = {})
    }
}
