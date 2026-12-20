package it.attendance100.mybicocca.ui.screen.profile

import androidx.compose.animation.ExperimentalSharedTransitionApi
import androidx.compose.animation.SharedTransitionScope
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import it.attendance100.mybicocca.core.text.asString
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Calculate
import androidx.compose.material.icons.outlined.Tune
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import it.attendance100.mybicocca.core.version.AppBuildInfo
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.os.LocalIsTestEnvironment
import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.core.state.valueOrNull
import it.attendance100.mybicocca.domain.model.settings.BadgeCardTheme
import it.attendance100.mybicocca.domain.model.transcript.TranscriptRow
import it.attendance100.mybicocca.domain.model.transcript.TranscriptStats
import it.attendance100.mybicocca.ui.component.career.CareerPager
import it.attendance100.mybicocca.ui.component.career.CareerPagerState
import it.attendance100.mybicocca.ui.component.feedback.ErrorBanner
import it.attendance100.mybicocca.ui.component.modal.SheetMotion
import it.attendance100.mybicocca.ui.component.search.SearchLazyFocusBox
import it.attendance100.mybicocca.ui.component.search.animateScrollAndCenterItem
import it.attendance100.mybicocca.ui.component.text.SectionHeader
import it.attendance100.mybicocca.ui.navigation.LocalAppNavigator
import it.attendance100.mybicocca.ui.navigation.LocalSearchFocusCoordinator
import it.attendance100.mybicocca.ui.navigation.SearchFocusTargets
import it.attendance100.mybicocca.ui.navigation.route.SheetRoute
import it.attendance100.mybicocca.ui.navigation.transitions.LocalAnimatedContentScope
import it.attendance100.mybicocca.ui.navigation.transitions.SharedElementKey
import it.attendance100.mybicocca.ui.navigation.transitions.bicoccaSharedBounds
import it.attendance100.mybicocca.ui.screen.profile.component.GradeTrendChart
import it.attendance100.mybicocca.ui.screen.profile.component.ProgressStatCard
import it.attendance100.mybicocca.ui.screen.profile.component.SkeletonProfileContent
import it.attendance100.mybicocca.ui.screen.profile.component.StatCard
import it.attendance100.mybicocca.ui.screen.profile.component.StudentCard
import it.attendance100.mybicocca.ui.screen.profile.subscreen.examsByYear.ExamValueMode
import it.attendance100.mybicocca.ui.screen.settings.subscreen.badgeWaveDebug.BadgeWaveDebugViewModel
import kotlinx.coroutines.launch
import java.util.Locale

/**
 * Profile body of [ProfileScreen], which wraps it in pull-to-refresh; split out so tests can
 * compose it without the refresh container.
 *
 * Renders a scrolling column: the flippable [StudentCard] (hidden until the account
 * loads), the "Statistiche" grid of average and progress tiles, and the "Andamento" grade
 * trend chart. The average tiles open the hypothetical-average calculator sheet
 * ([SheetRoute.HypotheticalGrade]) in arithmetic or weighted mode; the progress tiles open
 * the libretto sheet ([SheetRoute.ExamsByYear]) on the grades or credits view. Guided search
 * lands here via [ProfileViewModel.openCalculatorRequests], opening the calculator
 * directly in weighted mode.
 *
 * The first-load skeleton is gated on the cache snapshot itself: [Loadable.NotYetLoaded]
 * means the cache has not emitted yet, while a refresh over loaded data keeps the content
 * on screen.
 */
@OptIn(ExperimentalSharedTransitionApi::class)
@Composable
fun ProfileContent(
    modifier: Modifier = Modifier,
    viewModel: ProfileViewModel,
    pager: CareerPagerState? = null,
) {
    val error by viewModel.errorMessage.collectAsStateWithLifecycle()
    val account by viewModel.account.collectAsStateWithLifecycle()
    val activeCareer by viewModel.activeCareer.collectAsStateWithLifecycle()
    val photoFile by viewModel.photoFile.collectAsStateWithLifecycle()
    val badgeCardTheme by viewModel.badgeCardTheme.collectAsStateWithLifecycle()

    val navigator = LocalAppNavigator.current
    val animatedScope = LocalAnimatedContentScope.current
    val coordinator = LocalSearchFocusCoordinator.current
    val focusRequest = coordinator?.current?.collectAsStateWithLifecycle()?.value

    LaunchedEffect(viewModel, navigator) {
        viewModel.openCalculatorRequests.collect {
            navigator?.navigate(SheetRoute.HypotheticalGrade(weighted = true))
        }
    }

    val badgeCareer = pager?.targetCareer ?: activeCareer
    var badgePlayToken by remember { mutableIntStateOf(0) }

    LaunchedEffect(focusRequest?.id, account != null) {
        val active = focusRequest ?: return@LaunchedEffect
        if (active.targetKey != SearchFocusTargets.PROFILE_BADGE) return@LaunchedEffect
        if (account == null) return@LaunchedEffect
        coordinator.consume(active.id)
        badgePlayToken++
    }

    Column(modifier.testTag(ProfileTestTags.ROOT)) {
        ErrorBanner(
            message = error?.asString(),
            onDismiss = viewModel::clearError,
        )

        account?.let { acc ->
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 12.dp),
            ) {
                val heroModifier = Modifier.bicoccaSharedBounds(
                    key = SharedElementKey.ProfileHeroCard(acc.id),
                    enter = fadeIn(tween(280, delayMillis = 60, easing = SheetMotion.HeroExpandEasing)),
                    exit = fadeOut(tween(150)),
                    resizeMode = SharedTransitionScope.ResizeMode.scaleToBounds(ContentScale.FillWidth, Alignment.Center),
                    zIndexInOverlay = 1f,
                    clipShape = RoundedCornerShape(20.dp),
                    boundsTransform = ProfileHeroBoundsTransform,
                )
                val nameHeroModifier = Modifier.bicoccaSharedBounds(
                    key = SharedElementKey.ProfileHeroName(acc.id),
                    enter = fadeIn(tween(280, delayMillis = 80, easing = SheetMotion.HeroExpandEasing)),
                    exit = fadeOut(tween(160)),
                    resizeMode = SharedTransitionScope.ResizeMode.scaleToBounds(ContentScale.FillWidth, Alignment.CenterStart),
                    zIndexInOverlay = 3f,
                    boundsTransform = ProfileHeroBoundsTransform,
                )
                SearchLazyFocusBox(
                    underline = false,
                    playToken = badgePlayToken,
                    shape = RoundedCornerShape(20.dp),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    StudentCard(
                        account = acc,
                        career = badgeCareer,
                        photoFile = photoFile,
                        enabled = true,
                        modifier = Modifier
                            .fillMaxWidth()
                            .then(heroModifier)
                            .testTag(ProfileTestTags.STUDENT_CARD),
                        theme = badgeCardTheme,
                        nameModifier = nameHeroModifier,
                    )
                }
                if (AppBuildInfo.buildType == "debug" && !LocalIsTestEnvironment.current) {
                    val debugBarModifier = if (animatedScope != null) {
                        with(animatedScope) {
                            Modifier.animateEnterExit(
                                enter = fadeIn(tween(300, delayMillis = 100, easing = SheetMotion.HeroExpandEasing)) +
                                    slideInVertically(
                                        tween(420, delayMillis = 70, easing = SheetMotion.HeroExpandEasing),
                                    ) { it / 5 },
                                exit = fadeOut(tween(150)) + slideOutVertically(tween(240)) { it / 6 },
                            )
                        }
                    } else {
                        Modifier
                    }
                    ProfileBadgeWaveDebugBar(
                        currentTheme = badgeCardTheme,
                        onOpenTuner = { navigator?.navigate(SheetRoute.BadgeWaveDebug) },
                        modifier = Modifier
                            .padding(top = 10.dp)
                            .then(debugBarModifier),
                    )
                }
            }
        }

        if (pager == null) {
            val stats by viewModel.stats.collectAsStateWithLifecycle()
            val rows by viewModel.transcriptRows.collectAsStateWithLifecycle()
            CareerProfile(
                statsLoadable = stats,
                rowsLoadable = rows,
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth(),
            )
        } else {
            CareerPager(
                state = pager,
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth(),
            ) { page ->
                val transcript by remember(page.id) { viewModel.transcriptOf(page.id) }.collectAsStateWithLifecycle()
                CareerProfile(
                    statsLoadable = transcript.stats,
                    rowsLoadable = transcript.rows,
                    isActivePage = page.id == pager.targetId,
                    modifier = Modifier.fillMaxSize(),
                )
            }
        }
    }
}

/** One career's swipeable body below the pinned badge: its statistics and grade trend. */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun CareerProfile(
    statsLoadable: Loadable<TranscriptStats>,
    rowsLoadable: Loadable<List<TranscriptRow>>,
    modifier: Modifier = Modifier,
    isActivePage: Boolean = true,
) {
    val stats = statsLoadable.valueOrNull()
    val rows = rowsLoadable.valueOrNull().orEmpty()
    val navigator = LocalAppNavigator.current
    val animatedScope = LocalAnimatedContentScope.current
    val listState = rememberLazyListState()
    val coordinator = LocalSearchFocusCoordinator.current
    val focusRequest = coordinator?.current?.collectAsStateWithLifecycle()?.value
    val scope = rememberCoroutineScope()
    var highlightedTarget by remember { mutableStateOf<String?>(null) }
    var highlightToken by remember { mutableIntStateOf(0) }

    LaunchedEffect(focusRequest?.id, isActivePage, statsLoadable is Loadable.NotYetLoaded) {
        if (!isActivePage || statsLoadable is Loadable.NotYetLoaded) return@LaunchedEffect
        val active = focusRequest ?: return@LaunchedEffect
        val targetItemIndex = when (active.targetKey) {
            SearchFocusTargets.PROFILE_ARITHMETIC_AVG,
            SearchFocusTargets.PROFILE_WEIGHTED_AVG,
            SearchFocusTargets.PROFILE_PASSED_EXAMS,
            SearchFocusTargets.PROFILE_CREDITS -> 0
            SearchFocusTargets.PROFILE_GRADE_TREND -> 1
            else -> return@LaunchedEffect
        }
        coordinator.consume(active.id)
        scope.launch {
            listState.animateScrollAndCenterItem(targetItemIndex)
            highlightedTarget = active.targetKey
            highlightToken++
        }
    }

    fun Modifier.staggeredSection(delayMs: Int, slideDivisor: Int): Modifier =
        if (animatedScope != null) {
            with(animatedScope) {
                animateEnterExit(
                    enter = fadeIn(tween(300, delayMillis = delayMs, easing = SheetMotion.HeroExpandEasing)) +
                        slideInVertically(
                            tween(420, delayMillis = (delayMs - 30).coerceAtLeast(0), easing = SheetMotion.HeroExpandEasing),
                        ) { it / slideDivisor },
                    exit = fadeOut(tween(150)) +
                        slideOutVertically(tween(240)) { it / (slideDivisor + 1) },
                )
            }
        } else {
            this
        }

    Column(modifier) {
        if (statsLoadable is Loadable.NotYetLoaded) {
            SkeletonProfileContent(modifier = Modifier.testTag(ProfileTestTags.STATE_SKELETON))
        } else {
            LazyColumn(
                state = listState,
                modifier = Modifier
                    .fillMaxSize()
                    .testTag(ProfileTestTags.STATE_CONTENT),
                contentPadding = PaddingValues(
                    start = 16.dp,
                    end = 16.dp,
                    bottom = 16.dp,
                    top = 8.dp,
                ),
                verticalArrangement = Arrangement.spacedBy(20.dp),
            ) {
                item {
                    Column(modifier = Modifier.staggeredSection(delayMs = 110, slideDivisor = 4)) {
                        SectionHeader(
                            title = stringResource(R.string.profile_statistics),
                            modifier = Modifier.padding(bottom = 12.dp),
                        )
                        StatisticsGrid(
                            stats = stats,
                            highlightedTarget = highlightedTarget,
                            highlightToken = highlightToken,
                            onCalculateArithmetic = {
                                navigator?.navigate(SheetRoute.HypotheticalGrade(weighted = false))
                            },
                            onCalculateWeighted = {
                                navigator?.navigate(SheetRoute.HypotheticalGrade(weighted = true))
                            },
                            onShowExams = { navigator?.navigate(SheetRoute.ExamsByYear(ExamValueMode.Grade)) },
                            onShowCredits = { navigator?.navigate(SheetRoute.ExamsByYear(ExamValueMode.Credits)) },
                        )
                    }
                }

                item {
                    Column(modifier = Modifier.staggeredSection(delayMs = 180, slideDivisor = 3)) {
                        SectionHeader(
                            title = stringResource(R.string.profile_trend),
                            modifier = Modifier.padding(bottom = 12.dp),
                        )
                        SearchLazyFocusBox(
                            underline = false,
                            playToken = if (highlightedTarget == SearchFocusTargets.PROFILE_GRADE_TREND) highlightToken else 0,
                            shape = RoundedCornerShape(20.dp),
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            GradeTrendChart(
                                rows = rows,
                                modifier = Modifier.testTag(ProfileTestTags.GRADE_CHART),
                            )
                        }
                    }
                }
            }
        }
    }
}

/**
 * Two-by-two stat grid: arithmetic and weighted average tiles, each with a calculator
 * affordance, above passed-exams and earned-credits progress tiles that open the
 * exams-by-year breakdown.
 */
@Composable
private fun StatisticsGrid(
    stats: TranscriptStats?,
    highlightedTarget: String?,
    highlightToken: Int,
    onCalculateArithmetic: () -> Unit,
    onCalculateWeighted: () -> Unit,
    onShowExams: () -> Unit,
    onShowCredits: () -> Unit,
) {
    val textColor = MaterialTheme.colorScheme.onSurface
    val primaryColor = MaterialTheme.colorScheme.primary

    val rowHeight = 110.dp

    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Row(
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            modifier = Modifier.height(rowHeight),
        ) {
            SearchLazyFocusBox(
                underline = false,
                playToken = if (highlightedTarget == SearchFocusTargets.PROFILE_ARITHMETIC_AVG) highlightToken else 0,
                shape = RoundedCornerShape(16.dp),
                modifier = Modifier
                    .weight(1f)
                    .fillMaxHeight(),
            ) {
                StatCard(
                    modifier = Modifier
                        .fillMaxSize()
                        .testTag(ProfileTestTags.STAT_ARITHMETIC),
                    title = stringResource(R.string.profile_arithmetic_average),
                    value = stats?.arithmeticAverage?.let {
                        String.format(
                            Locale.getDefault(),
                            "%.2f",
                            it
                        )
                    } ?: "—",
                    textColor = textColor,
                    icon = { m ->
                        Icon(
                            Icons.Filled.Calculate,
                            contentDescription = stringResource(R.string.profile_calc_hypothetical),
                            tint = primaryColor,
                            modifier = m
                        )
                    },
                    iconOnClick = onCalculateArithmetic,
                    onClick = onCalculateArithmetic,
                )
            }
            SearchLazyFocusBox(
                underline = false,
                playToken = if (highlightedTarget == SearchFocusTargets.PROFILE_WEIGHTED_AVG) highlightToken else 0,
                shape = RoundedCornerShape(16.dp),
                modifier = Modifier
                    .weight(1f)
                    .fillMaxHeight(),
            ) {
                StatCard(
                    modifier = Modifier
                        .fillMaxSize()
                        .testTag(ProfileTestTags.STAT_WEIGHTED),
                    title = stringResource(R.string.profile_weighted_average),
                    value = stats?.weightedAverage?.let {
                        String.format(
                            Locale.getDefault(),
                            "%.2f",
                            it
                        )
                    } ?: "—",
                    textColor = textColor,
                    icon = { m ->
                        Icon(
                            Icons.Filled.Calculate,
                            contentDescription = stringResource(R.string.profile_calc_hypothetical),
                            tint = primaryColor,
                            modifier = m
                        )
                    },
                    iconOnClick = onCalculateWeighted,
                    onClick = onCalculateWeighted,
                )
            }
        }
        Row(
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            modifier = Modifier.height(rowHeight),
        ) {
            SearchLazyFocusBox(
                underline = false,
                playToken = if (highlightedTarget == SearchFocusTargets.PROFILE_PASSED_EXAMS) highlightToken else 0,
                shape = RoundedCornerShape(16.dp),
                modifier = Modifier
                    .weight(1f)
                    .fillMaxHeight(),
            ) {
                ProgressStatCard(
                    modifier = Modifier
                        .fillMaxSize()
                        .testTag(ProfileTestTags.PROGRESS_EXAMS),
                    title = stringResource(R.string.profile_exams_taken),
                    current = stats?.passedExamCount ?: 0,
                    total = stats?.plannedExamCount ?: 0,
                    textColor = textColor,
                    progressbar = true,
                    onClick = onShowExams,
                )
            }
            SearchLazyFocusBox(
                underline = false,
                playToken = if (highlightedTarget == SearchFocusTargets.PROFILE_CREDITS) highlightToken else 0,
                shape = RoundedCornerShape(16.dp),
                modifier = Modifier
                    .weight(1f)
                    .fillMaxHeight(),
            ) {
                ProgressStatCard(
                    modifier = Modifier
                        .fillMaxSize()
                        .testTag(ProfileTestTags.PROGRESS_CREDITS),
                    title = stringResource(R.string.profile_credits_earned),
                    current = stats?.passedCredits?.toInt() ?: 0,
                    total = stats?.totalCreditsRequired?.toInt() ?: 0,
                    textColor = textColor,
                    progressbar = true,
                    onClick = onShowCredits,
                )
            }
        }
    }
}


@Composable
private fun ProfileBadgeWaveDebugBar(
    currentTheme: BadgeCardTheme,
    onOpenTuner: () -> Unit,
    modifier: Modifier = Modifier,
    debugViewModel: BadgeWaveDebugViewModel = hiltViewModel(),
) {
    val isWaveRunning by debugViewModel.isWaveRunning.collectAsStateWithLifecycle()
    val nextLabel = if (currentTheme == BadgeCardTheme.Default) "White" else "Standard"

    Row(
        modifier = modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        FilledTonalButton(
            onClick = debugViewModel::toggleFinish,
            enabled = !isWaveRunning,
            modifier = Modifier.weight(1f),
        ) {
            Text(if (isWaveRunning) "Sweeping…" else "Wave → $nextLabel")
        }
        OutlinedButton(onClick = onOpenTuner) {
            Icon(
                imageVector = Icons.Outlined.Tune,
                contentDescription = null,
                modifier = Modifier.padding(end = 6.dp),
            )
            Text("Tune")
        }
    }
}
