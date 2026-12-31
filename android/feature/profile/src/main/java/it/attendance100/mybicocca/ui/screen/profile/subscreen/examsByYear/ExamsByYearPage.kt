package it.attendance100.mybicocca.ui.screen.profile.subscreen.examsByYear

import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.PagerDefaults
import androidx.compose.foundation.pager.PagerState
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.outlined.Schedule
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import it.attendance100.mybicocca.ui.component.modal.sheetBodyWeight
import it.attendance100.mybicocca.ui.component.modal.fillSheetPage
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.domain.model.transcript.PrerequisiteStatus
import it.attendance100.mybicocca.domain.model.transcript.TranscriptRow
import it.attendance100.mybicocca.domain.model.transcript.TranscriptRowState
import it.attendance100.mybicocca.domain.model.transcript.TranscriptStats
import it.attendance100.mybicocca.ui.component.input.SegmentedSwitch
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec
import it.attendance100.mybicocca.ui.component.modal.SheetPager
import it.attendance100.mybicocca.ui.component.modal.LocalSheetDismissControl
import it.attendance100.mybicocca.ui.component.modal.sheetScrollClip
import it.attendance100.mybicocca.ui.component.search.SearchLazyFocusBox
import it.attendance100.mybicocca.ui.component.search.animateScrollAndCenterItem
import it.attendance100.mybicocca.ui.component.search.drawTitleSearchSquiggle
import it.attendance100.mybicocca.ui.navigation.LocalSearchFocusCoordinator
import it.attendance100.mybicocca.ui.screen.profile.subscreen.courseDetail.CourseDetailPage
import it.attendance100.mybicocca.ui.screen.registry.state.RegistryBadgeTone
import it.attendance100.mybicocca.ui.screen.registry.theme.registryBadgeTone
import it.attendance100.mybicocca.ui.theme.accentText
import kotlinx.coroutines.launch

private val PassedGreen = Color(0xFF1FA84B)
private const val SUPERNUMERARY_YEAR = Int.MAX_VALUE
private const val EXAM_ROW_TARGET_PREFIX = "exams_by_year:row:"

/**
 * Libretto sheet page: a [SheetPager] (pinned morphing header over a two-level body).
 * The root level pages between the grades (Voti) and credits (Crediti) views of the exams
 * grouped by study-plan year — passed exams first within each year — with any out-of-plan
 * (supernumerary) activities grouped at the bottom, and the segmented switch and swipes
 * driving the same pager; its header counts passed exams or earned CFU against the career
 * totals in [stats] (the same figures as the profile tiles). Tapping a course pushes
 * [CourseDetailPage] in place while the header morphs to the exam name and code.
 *
 * The header title and switch follow [PagerState.targetPage] so they track a swipe as soon
 * as it commits rather than when the page settles. System back walks the detail level up
 * to the list before dismissing the sheet, and the in-detail appelli action closes the
 * sheet before driving [onOpenAppelli], so the appelli sheet replaces it rather than
 * stacking above it.
 */
@Composable
fun ExamsByYearPage(
    rows: List<TranscriptRow>,
    stats: TranscriptStats?,
    initialMode: ExamValueMode,
    prerequisiteStatuses: Map<Long, PrerequisiteStatus>,
    onOpenAppelli: (courseKey: String) -> Unit,
    supernumerary: List<TranscriptRow> = emptyList(),
) {
    val dismissControl = LocalSheetDismissControl.current
    var detailRow by remember { mutableStateOf<TranscriptRow?>(null) }

    val byYear = remember(rows, supernumerary) {
        buildMap<Int, List<TranscriptRow>> {
            putAll(
                rows.sortedWith(
                    compareBy(
                        { it.courseYear },
                        { it.state != TranscriptRowState.Passed },
                        { it.activityName },
                    ),
                ).groupBy { it.courseYear },
            )
            if (supernumerary.isNotEmpty()) {
                put(
                    SUPERNUMERARY_YEAR,
                    supernumerary.sortedWith(
                        compareBy(
                            { it.state != TranscriptRowState.Passed },
                            { it.activityName },
                        ),
                    ),
                )
            }
        }.toSortedMap()
    }

    val pagerState = rememberPagerState(
        initialPage = if (initialMode == ExamValueMode.Grade) 0 else 1,
    ) { 2 }
    val mode = if (pagerState.targetPage == 0) ExamValueMode.Grade else ExamValueMode.Credits
    val current = detailRow
    val page: ExamsPage = current?.let { ExamsPage.Detail(it) } ?: ExamsPage.Exams

    val gradeListState = rememberLazyListState()
    val creditsListState = rememberLazyListState()
    val coordinator = LocalSearchFocusCoordinator.current
    val focusRequest = coordinator?.current?.collectAsStateWithLifecycle()?.value
    val scope = rememberCoroutineScope()
    var highlightedRowId by remember { mutableStateOf<Long?>(null) }
    var highlightToken by remember { mutableIntStateOf(0) }

    LaunchedEffect(focusRequest?.id, byYear) {
        val active = focusRequest ?: return@LaunchedEffect
        if (!active.targetKey.startsWith(EXAM_ROW_TARGET_PREFIX)) return@LaunchedEffect
        val rowId = active.targetKey.removePrefix(EXAM_ROW_TARGET_PREFIX).toLongOrNull()
            ?: return@LaunchedEffect
        val flatIndex = findExamFlatIndex(byYear, rowId)
        if (flatIndex < 0) return@LaunchedEffect

        detailRow = null
        coordinator.consume(active.id)
        scope.launch {
            val activeListState = if (pagerState.currentPage == 0) gradeListState else creditsListState
            activeListState.animateScrollAndCenterItem(flatIndex)
            highlightedRowId = rowId
            highlightToken++
        }
    }

    SheetPager(
        page = page,
        depth = { if (it is ExamsPage.Detail) 1 else 0 },
        backTo = if (current != null) ExamsPage.Exams else null,
        onBack = { detailRow = null },
        key = { target ->
            when (target) {
                ExamsPage.Exams -> -1L
                is ExamsPage.Detail -> target.row.id
            }
        },
        header = { target ->
            when (target) {
                ExamsPage.Exams -> if (mode == ExamValueMode.Grade) {
                    SheetHeaderSpec(
                        title = stringResource(R.string.profile_exams_passed),
                        subtitle = stats?.let {
                            stringResource(R.string.profile_exams_passed_of, it.passedExamCount, it.plannedExamCount)
                        },
                    )
                } else {
                    SheetHeaderSpec(
                        title = stringResource(R.string.profile_cfu_acquired),
                        subtitle = stats?.let {
                            stringResource(
                                R.string.profile_cfu_acquired_of,
                                it.passedCredits.toInt(),
                                it.totalCreditsRequired.toInt(),
                            )
                        },
                    )
                }

                is ExamsPage.Detail -> SheetHeaderSpec(
                    title = target.row.activityName,
                    subtitle = target.row.activityCode?.takeIf { it.isNotBlank() }
                        ?: "${formatCredits(target.row.credits)} CFU",
                )
            }
        },
    ) { target ->
        when (target) {
            ExamsPage.Exams -> ExamsListPage(
                byYear = byYear,
                mode = mode,
                pagerState = pagerState,
                gradeListState = gradeListState,
                creditsListState = creditsListState,
                prerequisiteStatuses = prerequisiteStatuses,
                highlightedRowId = highlightedRowId,
                highlightToken = highlightToken,
                onExamClick = { detailRow = it },
            )

            is ExamsPage.Detail -> CourseDetailPage(
                row = target.row,
                onOpenAppelli = { courseKey ->
                    detailRow = null
                    dismissControl?.dismiss()
                    onOpenAppelli(courseKey)
                },
            )
        }
    }
}

private fun findExamFlatIndex(byYear: Map<Int, List<TranscriptRow>>, rowId: Long): Int {
    var flatIndex = 0
    for ((_, exams) in byYear) {
        flatIndex++ // YearLabel header
        val idx = exams.indexOfFirst { it.id == rowId }
        if (idx >= 0) return flatIndex + idx
        flatIndex += exams.size
    }
    return -1
}

private sealed interface ExamsPage {
    data object Exams : ExamsPage
    data class Detail(val row: TranscriptRow) : ExamsPage
}

/**
 * Root level of the libretto sheet: the Voti/Crediti pager above the segmented switch.
 * The pager snaps with a decelerating tween — a stiff critically-damped spring reads as a
 * hard snap and the underdamped expressive spatial spec overshoots and wobbles at the
 * edge — and runs without an overscroll effect, because leftover fling velocity at the
 * page bound would stretch the content at the end of every swipe.
 */
@Composable
private fun ExamsListPage(
    byYear: Map<Int, List<TranscriptRow>>,
    mode: ExamValueMode,
    pagerState: PagerState,
    gradeListState: LazyListState,
    creditsListState: LazyListState,
    prerequisiteStatuses: Map<Long, PrerequisiteStatus>,
    highlightedRowId: Long?,
    highlightToken: Int,
    onExamClick: (TranscriptRow) -> Unit,
    modifier: Modifier = Modifier,
) {
    val scope = rememberCoroutineScope()

    val flingBehavior = PagerDefaults.flingBehavior(
        state = pagerState,
        snapAnimationSpec = tween(durationMillis = 350, easing = FastOutSlowInEasing),
    )

    Column(modifier = modifier.fillSheetPage()) {
        HorizontalPager(
            state = pagerState,
            flingBehavior = flingBehavior,
            overscrollEffect = null,
            modifier = Modifier
                .sheetBodyWeight(this)
                .fillMaxWidth(),
            verticalAlignment = Alignment.Top,
        ) { page ->
            val pageMode = if (page == 0) ExamValueMode.Grade else ExamValueMode.Credits
            val listState = if (page == 0) gradeListState else creditsListState
            LazyColumn(
                state = listState,
                modifier = Modifier
                    .fillSheetPage()
                    .padding(horizontal = 16.dp)
                    .sheetScrollClip(aboveFooter = true),
                contentPadding = PaddingValues(bottom = 16.dp),
                verticalArrangement = Arrangement.spacedBy(2.dp),
            ) {
                byYear.forEach { (year, exams) ->
                    item(key = "year-$page-$year") {
                        YearLabel(year = year)
                    }
                    itemsIndexed(exams, key = { _, exam -> "$page-${exam.id}" }) { index, exam ->
                        ExamCard(
                            exam = exam,
                            mode = pageMode,
                            prerequisiteStatus = prerequisiteStatuses[exam.id],
                            isFirst = index == 0,
                            isLast = index == exams.lastIndex,
                            highlightPlayToken = if (highlightedRowId == exam.id) highlightToken else 0,
                            onClick = { onExamClick(exam) },
                        )
                    }
                }
            }
        }

        Box(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 20.dp, vertical = 6.dp)
                .background(
                    MaterialTheme.colorScheme.surfaceContainerLow,
                    RoundedCornerShape(100),
                ),
        ) {
            SegmentedSwitch(
                options = ExamValueMode.entries,
                selected = mode,
                onSelected = { selected ->
                    scope.launch {
                        pagerState.animateScrollToPage(if (selected == ExamValueMode.Grade) 0 else 1)
                    }
                },
                label = {
                    if (it == ExamValueMode.Grade) stringResource(R.string.profile_grades) else stringResource(
                        R.string.profile_credits
                    )
                },
                borderColor = Color.White.copy(alpha = 0.5f),
            )
        }
    }
}

@Composable
private fun YearLabel(year: Int) {
    Text(
        text = when {
            year == SUPERNUMERARY_YEAR -> stringResource(R.string.profile_supernumerary_activities)
            year <= 0 -> stringResource(R.string.profile_prerequisites)
            else -> stringResource(R.string.profile_year, year)
        },
        style = MaterialTheme.typography.labelLarge,
        fontWeight = FontWeight.Bold,
        color = MaterialTheme.colorScheme.accentText(),
        modifier = Modifier.padding(start = 4.dp, top = 12.dp, bottom = 4.dp),
    )
}

/**
 * Exam row in a segmented year group: 28dp corners cap the group's ends, 6dp where cards
 * touch. The leading icon is a green check when passed, a neutral clock when pending, or
 * a compact warning badge — the registry Attention tone's soft container as fill with its
 * onContainer glyph — only when the activity is pending and its propedeuticità check
 * resolved to NotSatisfied. The trailing value shows the grade or the credits per [mode].
 */
@Composable
private fun ExamCard(
    exam: TranscriptRow,
    mode: ExamValueMode,
    prerequisiteStatus: PrerequisiteStatus?,
    isFirst: Boolean,
    isLast: Boolean,
    highlightPlayToken: Int = 0,
    onClick: () -> Unit,
) {
    val haptic = rememberHapticManager()
    val scheme = MaterialTheme.colorScheme
    val passed = exam.state == TranscriptRowState.Passed
    val prereqMissing = !passed && prerequisiteStatus == PrerequisiteStatus.NotSatisfied
    val shape = RoundedCornerShape(
        topStart = if (isFirst) 28.dp else 6.dp,
        topEnd = if (isFirst) 28.dp else 6.dp,
        bottomStart = if (isLast) 28.dp else 6.dp,
        bottomEnd = if (isLast) 28.dp else 6.dp,
    )

    SearchLazyFocusBox(
        playToken = highlightPlayToken,
        shape = shape,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Surface(
            onClick = { haptic.tap(); onClick() },
            color = scheme.surfaceContainer,
            shape = shape,
            modifier = Modifier.fillMaxWidth(),
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 14.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                if (prereqMissing) {
                    val warningTone = registryBadgeTone(RegistryBadgeTone.Attention)
                    Box(
                        modifier = Modifier
                            .size(24.dp)
                            .clip(RoundedCornerShape(8.dp))
                            .background(warningTone.container),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            imageVector = Icons.Outlined.WarningAmber,
                            contentDescription = stringResource(R.string.profile_course_prereq_unmet_short),
                            tint = warningTone.onContainer,
                            modifier = Modifier.size(16.dp),
                        )
                    }
                } else {
                    Icon(
                        imageVector = if (passed) Icons.Filled.CheckCircle else Icons.Outlined.Schedule,
                        contentDescription = if (passed) stringResource(R.string.profile_passed) else stringResource(
                            R.string.profile_pending
                        ),
                        tint = if (passed) PassedGreen else scheme.onSurfaceVariant,
                        modifier = Modifier.size(20.dp),
                    )
                }
                var titleLayout by remember { mutableStateOf<TextLayoutResult?>(null) }
                Text(
                    text = exam.activityName,
                    style = MaterialTheme.typography.bodyMedium,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    onTextLayout = { titleLayout = it },
                    modifier = Modifier
                        .weight(1f)
                        .drawTitleSearchSquiggle(titleLayout),
                )
                Text(
                    text = valueLabel(exam, mode),
                    fontSize = 15.sp,
                    fontWeight = FontWeight.Bold,
                    color = if (passed) scheme.onSurface else scheme.onSurfaceVariant,
                )
            }
        }
    }
}

private fun valueLabel(exam: TranscriptRow, mode: ExamValueMode): String = when (mode) {
    ExamValueMode.Grade -> when {
        exam.grade == null -> "—"
        exam.cumLaude -> "30L"
        else -> exam.grade.toString()
    }

    ExamValueMode.Credits -> "${formatCredits(exam.credits)} CFU"
}

private fun formatCredits(value: Float): String {
    val asInt = value.toInt()
    return if (value == asInt.toFloat()) asInt.toString() else "%.1f".format(value)
}
