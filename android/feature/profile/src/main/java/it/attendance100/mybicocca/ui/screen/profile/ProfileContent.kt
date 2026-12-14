package it.attendance100.mybicocca.ui.screen.profile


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
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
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
import it.attendance100.mybicocca.domain.model.account.Account
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.settings.BadgeCardTheme
import it.attendance100.mybicocca.domain.model.transcript.TranscriptRow
import it.attendance100.mybicocca.domain.model.transcript.TranscriptStats
import it.attendance100.mybicocca.ui.component.career.CareerPager
import it.attendance100.mybicocca.ui.component.career.CareerPagerState
import it.attendance100.mybicocca.ui.component.feedback.ErrorBanner
import it.attendance100.mybicocca.ui.component.text.SectionHeader
import it.attendance100.mybicocca.ui.navigation.LocalAppNavigator
import it.attendance100.mybicocca.ui.navigation.route.SheetRoute
import it.attendance100.mybicocca.ui.screen.profile.component.GradeTrendChart
import it.attendance100.mybicocca.ui.screen.profile.component.ProgressStatCard
import it.attendance100.mybicocca.ui.screen.profile.component.SkeletonProfileContent
import it.attendance100.mybicocca.ui.screen.profile.component.StatCard
import it.attendance100.mybicocca.ui.screen.profile.component.StudentCard
import it.attendance100.mybicocca.ui.screen.profile.subscreen.examsByYear.ExamValueMode
import it.attendance100.mybicocca.ui.screen.settings.subscreen.badgeWaveDebug.BadgeWaveDebugViewModel
import java.io.File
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
@Composable
fun ProfileContent(
    modifier: Modifier = Modifier,
    viewModel: ProfileViewModel,
    pager: CareerPagerState? = null,
) {
    val error by viewModel.errorMessage.collectAsStateWithLifecycle()
    val account by viewModel.account.collectAsStateWithLifecycle()
    val photoFile by viewModel.photoFile.collectAsStateWithLifecycle()
    val badgeCardTheme by viewModel.badgeCardTheme.collectAsStateWithLifecycle()

    val navigator = LocalAppNavigator.current

    LaunchedEffect(viewModel, navigator) {
        viewModel.openCalculatorRequests.collect {
            navigator?.navigate(SheetRoute.HypotheticalGrade(weighted = true))
        }
    }

    Column(modifier.testTag(ProfileTestTags.ROOT)) {
        ErrorBanner(
            message = error?.asString(),
            onDismiss = viewModel::clearError,
        )

        if (pager == null) {
            val stats by viewModel.stats.collectAsStateWithLifecycle()
            val rows by viewModel.transcriptRows.collectAsStateWithLifecycle()
            val activeCareer by viewModel.activeCareer.collectAsStateWithLifecycle()
            CareerProfile(stats, rows, account, activeCareer, photoFile, badgeCardTheme)
        } else {
            CareerPager(pager, Modifier.fillMaxSize()) { page ->
                val transcript by remember(page.id) { viewModel.transcriptOf(page.id) }.collectAsStateWithLifecycle()
                CareerProfile(transcript.stats, transcript.rows, account, page.career, photoFile, badgeCardTheme)
            }
        }
    }
}

/** One career's page of the Profile: its badge, statistics and trend. */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun CareerProfile(
    statsLoadable: Loadable<TranscriptStats>,
    rowsLoadable: Loadable<List<TranscriptRow>>,
    account: Account?,
    career: Career?,
    photoFile: File?,
    badgeCardTheme: BadgeCardTheme,
) {
    val stats = statsLoadable.valueOrNull()
    val rows = rowsLoadable.valueOrNull().orEmpty()
    val navigator = LocalAppNavigator.current

    Column(Modifier.fillMaxSize()) {
        if (statsLoadable is Loadable.NotYetLoaded) {
            SkeletonProfileContent(modifier = Modifier.testTag(ProfileTestTags.STATE_SKELETON))
        } else {
            LazyColumn(
                modifier = Modifier
                    .fillMaxSize()
                    .testTag(ProfileTestTags.STATE_CONTENT),
                contentPadding = PaddingValues(
                    start = 16.dp,
                    end = 16.dp,
                    bottom = 16.dp,
                    top = 8.dp
                ),
                verticalArrangement = Arrangement.spacedBy(20.dp),
            ) {
                account?.let { acc ->
                    item {
                        StudentCard(
                            account = acc,
                            career = career,
                            photoFile = photoFile,
                            enabled = true,
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(top = 8.dp)
                                .testTag(ProfileTestTags.STUDENT_CARD),
                            theme = badgeCardTheme,
                        )
                        if (AppBuildInfo.buildType == "debug" && !LocalIsTestEnvironment.current) {
                            ProfileBadgeWaveDebugBar(
                                currentTheme = badgeCardTheme,
                                onOpenTuner = { navigator?.navigate(SheetRoute.BadgeWaveDebug) },
                                modifier = Modifier.padding(top = 10.dp),
                            )
                        }
                    }
                }

                item {
                    SectionHeader(
                        title = stringResource(R.string.profile_statistics),
                        modifier = Modifier.padding(bottom = 12.dp),
                    )
                    StatisticsGrid(
                        stats = stats,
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

                item {
                    SectionHeader(
                        title = stringResource(R.string.profile_trend),
                        modifier = Modifier.padding(bottom = 12.dp),
                    )
                    GradeTrendChart(
                        rows = rows,
                        modifier = Modifier.testTag(ProfileTestTags.GRADE_CHART),
                    )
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
            StatCard(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxHeight()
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
            StatCard(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxHeight()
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
        Row(
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            modifier = Modifier.height(rowHeight),
        ) {
            ProgressStatCard(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxHeight()
                    .testTag(ProfileTestTags.PROGRESS_EXAMS),
                title = stringResource(R.string.profile_exams_taken),
                current = stats?.passedExamCount ?: 0,
                total = stats?.plannedExamCount ?: 0,
                textColor = textColor,
                progressbar = true,
                onClick = onShowExams,
            )
            ProgressStatCard(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxHeight()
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
