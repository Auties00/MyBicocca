package it.attendance100.mybicocca.ui.screen.onboarding.component

import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.requiredWidth
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.unit.sp
import androidx.compose.ui.zIndex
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
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.automirrored.rounded.ArrowForward
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.ui.Alignment
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow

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
    signedInAs: String? = null,
    onContinue: () -> Unit = {},
    onChangeAccount: () -> Unit = {},
) {
    // Kept while the card animates out, so its text does not blank mid-exit.
    var shownAccount by remember { mutableStateOf(signedInAs.orEmpty()) }
    if (signedInAs != null) shownAccount = signedInAs
    val signedIn = signedInAs != null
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
        copy = {
            ElearningStepCopy()
            AnimatedVisibility(
                visible = signedIn,
                enter = expandVertically() + fadeIn(),
                exit = shrinkVertically() + fadeOut(),
            ) {
                ElearningSignedInCard(account = shownAccount, modifier = Modifier.padding(top = 16.dp))
            }
        },
        bottomActions = {
            OnboardingSegmentedActionRow(
                primaryText = stringResource(if (signedIn) R.string.onboarding_continue else R.string.onboarding_elearning_cta),
                primaryLeadingIcon = if (signedIn) Icons.AutoMirrored.Rounded.ArrowForward else Icons.AutoMirrored.Rounded.OpenInNew,
                primaryEnabled = signedIn || LocalIsOnline.current,
                primaryLoading = loading,
                primaryTestTag = if (signedIn) OnboardingTestTags.ELEARNING_CONTINUE else OnboardingTestTags.ELEARNING_LOGIN,
                onPrimaryClick = if (signedIn) onContinue else onSignIn,
                secondaryText = stringResource(R.string.onboarding_elearning_change_account).takeIf { signedIn },
                onSecondaryClick = onChangeAccount.takeIf { signedIn },
                secondaryTestTag = OnboardingTestTags.ELEARNING_CHANGE_ACCOUNT,
            )
        },
    )
}

/** Which Moodle account the browser signed in as, so a wrong saved session is caught here. */
@Composable
private fun ElearningSignedInCard(account: String, modifier: Modifier = Modifier) {
    val scheme = MaterialTheme.colorScheme
    Surface(
        shape = RoundedCornerShape(20.dp),
        color = scheme.surfaceContainerHigh,
        contentColor = scheme.onSurface,
        modifier = modifier
            .fillMaxWidth()
            .widthIn(max = 420.dp)
            .testTag(OnboardingTestTags.ELEARNING_SIGNED_IN),
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 16.dp, vertical = 14.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(
                imageVector = Icons.Rounded.CheckCircle,
                contentDescription = null,
                tint = scheme.primary,
                modifier = Modifier.size(22.dp),
            )
            Column {
                Text(
                    text = stringResource(R.string.onboarding_elearning_signed_in_as),
                    style = MaterialTheme.typography.bodyMedium,
                    color = scheme.onSurfaceVariant,
                )
                Text(
                    text = account,
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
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

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun ElearningPreviewScene(
    modifier: Modifier = Modifier,
    deviceType: DeviceType = LocalDeviceType.current,
) {
    val scheme = MaterialTheme.colorScheme
    val dark = LocalDarkTheme.current
    val motion = rememberOnboardingFloatMotion()

    val courses = remember { OnboardingDemoFixtures.demoCourses.take(2) }

    ProvideCourseAccentPalette(dark = dark) {
        val accentPalette = LocalCourseAccentPalette.current
        BoxWithConstraints(
            modifier = modifier
                .fillMaxSize()
                .padding(horizontal = 4.dp, vertical = 4.dp),
            contentAlignment = Alignment.Center,
        ) {
            val wide = deviceType != DeviceType.Phone || maxWidth >= 420.dp
            val contentMaxW = if (wide) 380.dp else 336.dp

            // Soft expressive backdrop clover drifting opposite foreground.
            Box(
                modifier = Modifier
                    .size(if (wide) 260.dp else 220.dp)
                    .onboardingFloatLayer(motion, depth = -0.45f, spinDirection = -1f, driftDp = 3f, perspectiveTiltDegrees = 3f)
                    .clip(MaterialShapes.Clover4Leaf.toShape())
                    .background(scheme.secondaryContainer.copy(alpha = 0.28f)),
            )

            Column(
                modifier = Modifier
                    .widthIn(max = contentMaxW)
                    .fillMaxWidth(),
                verticalArrangement = Arrangement.spacedBy(12.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                // Top: Stacked real E-Learning NotebookCards (just like the home screen).
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(if (wide) 180.dp else 160.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    courses.getOrNull(1)?.let { backCourse ->
                        val backEdition = CardEdition(
                            id = backCourse.id,
                            yearLabel = backCourse.year.toString(),
                            accent = accentPalette.accentFor(backCourse.id),
                            academicYear = backCourse.year,
                        )
                        Box(
                            modifier = Modifier
                                .requiredWidth(330.dp)
                                .offset(x = 18.dp, y = (-14).dp)
                                .onboardingFloatLayer(motion, depth = 0.55f, baseRotationZ = 4.5f, phaseOffset = 1.1f, driftDp = 3.5f)
                                .graphicsLayer {
                                    scaleX = 0.72f
                                    scaleY = 0.72f
                                    alpha = 0.9f
                                },
                        ) {
                            NotebookCard(
                                title = backCourse.title,
                                code = backCourse.code,
                                editions = listOf(backEdition),
                                activeEditionId = backCourse.id,
                                isFavourite = backCourse.favourite,
                                deadlines = emptyList(),
                                onClick = {},
                                onSelectEdition = {},
                                onToggleFavourite = {},
                                onDeadlineClick = {},
                            )
                        }
                    }

                    courses.firstOrNull()?.let { frontCourse ->
                        val frontEdition = CardEdition(
                            id = frontCourse.id,
                            yearLabel = frontCourse.year.toString(),
                            accent = accentPalette.accentFor(frontCourse.id),
                            academicYear = frontCourse.year,
                        )
                        Box(
                            modifier = Modifier
                                .requiredWidth(330.dp)
                                .offset(x = (-10).dp, y = 10.dp)
                                .zIndex(1f)
                                .onboardingFloatLayer(motion, depth = 0.95f, baseRotationZ = -2.5f, phaseOffset = 2.6f, driftDp = 4f)
                                .graphicsLayer {
                                    scaleX = 0.76f
                                    scaleY = 0.76f
                                },
                        ) {
                            NotebookCard(
                                title = frontCourse.title,
                                code = frontCourse.code,
                                editions = listOf(frontEdition),
                                activeEditionId = frontCourse.id,
                                isFavourite = frontCourse.favourite,
                                deadlines = frontCourse.deadlines.take(1),
                                onClick = {},
                                onSelectEdition = {},
                                onToggleFavourite = {},
                                onDeadlineClick = {},
                            )
                        }
                    }
                }

                // Bottom: Lecture video card + fanned fake slides side by side.
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(if (wide) 128.dp else 114.dp),
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    LectureVideoVignetteCard(
                        modifier = Modifier
                            .weight(0.54f)
                            .fillMaxHeight()
                            .onboardingFloatLayer(motion, depth = 1.05f, baseRotationZ = -2f, phaseOffset = 0.6f, driftDp = 4f),
                    )

                    FakeLectureSlidesStack(
                        modifier = Modifier
                            .weight(0.46f)
                            .fillMaxHeight()
                            .onboardingFloatLayer(motion, depth = 1.15f, baseRotationZ = 2f, phaseOffset = 3.8f, driftDp = 4.5f),
                    )
                }
            }
        }
    }
}

@Composable
private fun LectureVideoVignetteCard(modifier: Modifier = Modifier) {
    val scheme = MaterialTheme.colorScheme
    Surface(
        shape = RoundedCornerShape(18.dp),
        color = scheme.surfaceContainerHigh,
        tonalElevation = 2.dp,
        shadowElevation = 4.dp,
        modifier = modifier,
    ) {
        Column(modifier = Modifier.fillMaxSize()) {
            // 16:9 lecture video frame.
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .weight(1f)
                    .background(
                        Brush.linearGradient(
                            colors = listOf(
                                scheme.primaryContainer,
                                scheme.tertiaryContainer,
                            ),
                        ),
                    )
                    .padding(8.dp),
            ) {
                // Subtle chalkboard / formula lines in the background.
                Column(
                    modifier = Modifier.align(Alignment.TopStart),
                    verticalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    Box(
                        modifier = Modifier
                            .width(46.dp)
                            .height(3.dp)
                            .clip(CircleShape)
                            .background(scheme.onPrimaryContainer.copy(alpha = 0.24f)),
                    )
                    Box(
                        modifier = Modifier
                            .width(30.dp)
                            .height(3.dp)
                            .clip(CircleShape)
                            .background(scheme.onPrimaryContainer.copy(alpha = 0.16f)),
                    )
                }

                // Centered Play button.
                Box(
                    modifier = Modifier
                        .align(Alignment.Center)
                        .size(34.dp)
                        .clip(CircleShape)
                        .background(scheme.primary),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        imageVector = Icons.Rounded.PlayArrow,
                        contentDescription = null,
                        tint = scheme.onPrimary,
                        modifier = Modifier.size(20.dp),
                    )
                }

                // Duration chip.
                Surface(
                    shape = RoundedCornerShape(6.dp),
                    color = scheme.scrim.copy(alpha = 0.55f),
                    modifier = Modifier.align(Alignment.BottomEnd),
                ) {
                    Text(
                        text = "42:15",
                        fontSize = 9.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = androidx.compose.ui.graphics.Color.White,
                        modifier = Modifier.padding(horizontal = 5.dp, vertical = 1.dp),
                    )
                }

                // Progress bar along the bottom edge.
                Box(
                    modifier = Modifier
                        .align(Alignment.BottomStart)
                        .fillMaxWidth(0.62f)
                        .height(3.dp)
                        .clip(CircleShape)
                        .background(scheme.primary),
                )
            }

            // Compact caption footer.
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 10.dp, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Box(
                    modifier = Modifier
                        .size(8.dp)
                        .clip(CircleShape)
                        .background(scheme.primary),
                )
                Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                    Box(
                        modifier = Modifier
                            .width(74.dp)
                            .height(5.dp)
                            .clip(CircleShape)
                            .background(scheme.onSurface.copy(alpha = 0.65f)),
                    )
                    Box(
                        modifier = Modifier
                            .width(44.dp)
                            .height(3.5.dp)
                            .clip(CircleShape)
                            .background(scheme.onSurfaceVariant.copy(alpha = 0.4f)),
                    )
                }
            }
        }
    }
}

@Composable
private fun FakeLectureSlidesStack(modifier: Modifier = Modifier) {
    val scheme = MaterialTheme.colorScheme
    Box(
        modifier = modifier,
        contentAlignment = Alignment.Center,
    ) {
        // Back slide peeking behind.
        Surface(
            shape = RoundedCornerShape(14.dp),
            color = scheme.secondaryContainer,
            tonalElevation = 1.dp,
            modifier = Modifier
                .fillMaxWidth(0.92f)
                .aspectRatio(1.42f)
                .offset(x = (-6).dp, y = (-8).dp)
                .graphicsLayer { rotationZ = -7f },
        ) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(10.dp),
            ) {
                Box(
                    modifier = Modifier
                        .width(42.dp)
                        .height(4.dp)
                        .clip(CircleShape)
                        .background(scheme.onSecondaryContainer.copy(alpha = 0.35f)),
                )
            }
        }

        // Front slide with title bar, bullet points, and miniature diagram.
        Surface(
            shape = RoundedCornerShape(14.dp),
            color = scheme.surfaceContainerLowest,
            shadowElevation = 5.dp,
            modifier = Modifier
                .fillMaxWidth(0.94f)
                .aspectRatio(1.42f)
                .offset(x = 4.dp, y = 6.dp)
                .graphicsLayer { rotationZ = 4f }
                .border(
                    width = 1.dp,
                    color = scheme.outlineVariant.copy(alpha = 0.55f),
                    shape = RoundedCornerShape(14.dp),
                ),
        ) {
            Column(modifier = Modifier.fillMaxSize()) {
                // Slide header bar.
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(16.dp)
                        .background(scheme.primaryContainer)
                        .padding(horizontal = 8.dp),
                    contentAlignment = Alignment.CenterStart,
                ) {
                    Box(
                        modifier = Modifier
                            .width(48.dp)
                            .height(4.dp)
                            .clip(CircleShape)
                            .background(scheme.onPrimaryContainer.copy(alpha = 0.7f)),
                    )
                }

                // Slide body: bullets on left, mini bar diagram on right.
                Row(
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(horizontal = 8.dp, vertical = 8.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(
                        modifier = Modifier.weight(1f),
                        verticalArrangement = Arrangement.spacedBy(5.dp),
                    ) {
                        listOf(0.95f, 0.78f, 0.86f).forEach { frac ->
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(4.dp),
                            ) {
                                Box(
                                    modifier = Modifier
                                        .size(3.5.dp)
                                        .clip(CircleShape)
                                        .background(scheme.primary),
                                )
                                Box(
                                    modifier = Modifier
                                        .fillMaxWidth(frac)
                                        .height(3.5.dp)
                                        .clip(CircleShape)
                                        .background(scheme.onSurfaceVariant.copy(alpha = 0.45f)),
                                )
                            }
                        }
                    }

                    // Mini diagram box.
                    Row(
                        modifier = Modifier
                            .width(34.dp)
                            .fillMaxHeight()
                            .clip(RoundedCornerShape(6.dp))
                            .background(scheme.surfaceContainerHigh)
                            .padding(horizontal = 4.dp, vertical = 5.dp),
                        horizontalArrangement = Arrangement.spacedBy(3.dp, Alignment.CenterHorizontally),
                        verticalAlignment = Alignment.Bottom,
                    ) {
                        listOf(0.45f, 0.85f, 0.65f).forEachIndexed { idx, h ->
                            Box(
                                modifier = Modifier
                                    .width(5.dp)
                                    .fillMaxHeight(h)
                                    .clip(RoundedCornerShape(topStart = 2.dp, topEnd = 2.dp))
                                    .background(if (idx == 1) scheme.primary else scheme.secondary.copy(alpha = 0.65f)),
                            )
                        }
                    }
                }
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

/** Signed in: the step names the account and offers to change it before moving on. */
@OnboardingScreenPreviews
@Composable
private fun ElearningStepPageSignedInPreview() {
    OnboardingPreviewTheme {
        ElearningStepPage(
            applySystemBarPadding = false,
            showTourMedia = false,
            loading = false,
            onSignIn = {},
            signedInAs = "m.rossi@campus.unimib.it",
        )
    }
}
