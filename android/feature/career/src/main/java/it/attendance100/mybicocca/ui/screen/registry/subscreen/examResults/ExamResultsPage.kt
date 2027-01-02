package it.attendance100.mybicocca.ui.screen.registry.subscreen.examResults

import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.PagerDefaults
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Grading
import androidx.compose.material.icons.automirrored.outlined.Notes
import androidx.compose.material.icons.outlined.CalendarMonth
import androidx.compose.material.icons.outlined.CloudOff
import androidx.compose.material.icons.outlined.TaskAlt
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ButtonGroupDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalLocale
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringArrayResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import it.attendance100.mybicocca.domain.model.account.AccountService
import it.attendance100.mybicocca.ui.component.modal.sheetBodyWeight
import it.attendance100.mybicocca.ui.component.modal.fillSheetState
import it.attendance100.mybicocca.ui.component.modal.fillSheetPage
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.os.currentLocale
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.core.state.SyncStatus
import it.attendance100.mybicocca.core.state.valueOrNull
import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.domain.model.exam.AcknowledgmentStatus
import it.attendance100.mybicocca.domain.model.exam.ExamGrade
import it.attendance100.mybicocca.domain.model.exam.ExamResult
import it.attendance100.mybicocca.domain.model.exam.requiresStudentDecision
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.CareerInView
import it.attendance100.mybicocca.domain.model.sync.SavedData
import it.attendance100.mybicocca.ui.component.button.RetryButton
import it.attendance100.mybicocca.ui.component.button.SheetFilterDropdown
import it.attendance100.mybicocca.ui.component.button.SheetHeaderActions
import it.attendance100.mybicocca.ui.component.career.CareerPager
import it.attendance100.mybicocca.ui.component.career.CareerSwitch
import it.attendance100.mybicocca.ui.component.career.rememberCareerPagerState
import it.attendance100.mybicocca.ui.component.career.ClosedCareerMessage
import it.attendance100.mybicocca.ui.component.career.closedCareerSubtitle
import it.attendance100.mybicocca.ui.component.career.closedCareerTitle
import it.attendance100.mybicocca.ui.component.card.DetailFactCard
import it.attendance100.mybicocca.ui.component.exam.ExamGradeBadge
import it.attendance100.mybicocca.ui.component.exam.shortLabel
import it.attendance100.mybicocca.ui.component.feedback.EmptyState
import it.attendance100.mybicocca.ui.component.feedback.SavedDataNotice
import it.attendance100.mybicocca.ui.component.feedback.friendlyMessage
import it.attendance100.mybicocca.ui.component.feedback.rememberMinDurationLoading
import it.attendance100.mybicocca.ui.component.input.SegmentedSwitch
import it.attendance100.mybicocca.ui.component.modal.SheetLoadingIndicator
import it.attendance100.mybicocca.ui.component.modal.SheetMessage
import it.attendance100.mybicocca.ui.component.modal.SheetOutcome
import it.attendance100.mybicocca.ui.component.modal.SheetResultPage
import it.attendance100.mybicocca.ui.component.modal.SheetPager
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec
import it.attendance100.mybicocca.ui.component.modal.rememberLastNonNull
import it.attendance100.mybicocca.ui.component.modal.sheetScrollClip
import it.attendance100.mybicocca.ui.component.screen.LoadAfterSignIn
import it.attendance100.mybicocca.ui.navigation.DisposableEffectOnPop
import it.attendance100.mybicocca.ui.screen.registry.subscreen.examResults.state.ExamResultActionState
import it.attendance100.mybicocca.ui.screen.registry.subscreen.examResults.state.ExamResultEvent
import it.attendance100.mybicocca.ui.screen.registry.subscreen.examResults.state.ExamResultFilter
import it.attendance100.mybicocca.ui.screen.registry.subscreen.examResults.state.groupByFilter
import it.attendance100.mybicocca.ui.theme.LocalDarkTheme
import it.attendance100.mybicocca.ui.theme.accentText
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit

/**
 * Esiti: published exam outcomes as a modal sheet, in the same modal language as edifici
 * and appelli — a pinned morphing header over a paged body (feed -> esito detail -> reject
 * confirmation / result). The feed shows the outcomes of the career in view, with the career
 * switch at its foot, split into the outcomes still waiting for the student's accept/reject
 * decision and the already-settled register: two pager tabs chosen by swiping or with the
 * drop-down in the header; the grade leads everywhere, in an expressive polygon whose shape
 * encodes the outcome. System back walks the pager up one level (predictively, header and
 * body in lockstep) before dismissing.
 *
 * The sheet container is owned by ModalSceneStrategy, but this keeps its own page state
 * machine on a [SheetPager], since the confirm and result pages are ephemeral, not
 * real destinations. The ViewModel is shell-scoped and outlives the sheet: a re-open
 * renders the cached snapshot instantly while a background refresh runs. The detail page
 * re-derives its esito from the live list by identity, so a refresh updates it in place
 * and the optimistic removal after an accept/reject drops back to the feed rather than
 * rendering a stale snapshot; action outcomes render as a dedicated in-sheet result page.
 * The header subtitle follows the visible pager tab — tab state belongs to the pager
 * itself (including the initial landing tab) and is only reported upward, so the selection
 * must not be re-keyed on the data or a refresh would reset it out from under the pager.
 * The root covers first-load failure (retry page), minimum-duration loading, and the
 * all-empty state.
 */
@Composable
fun ExamResultsPage(
    viewModel: ExamResultsViewModel,
) {
    val resultsData by viewModel.results.collectAsStateWithLifecycle()
    val actionState by viewModel.actionState.collectAsStateWithLifecycle()
    val resultsByCareer by viewModel.resultsByCareer.collectAsStateWithLifecycle()
    val statusByCareer by viewModel.statusByCareer.collectAsStateWithLifecycle()
    val view by viewModel.careers.collectAsStateWithLifecycle()
    val todo by viewModel.todo.collectAsStateWithLifecycle()
    val pendingResultId by viewModel.pendingResultId.collectAsStateWithLifecycle()

    LaunchedEffect(viewModel) {
        if (viewModel.results.value is Loadable.Loaded) viewModel.refresh()
    }
    LoadAfterSignIn(AccountService.ESSE3) { viewModel.refresh() }
    DisposableEffectOnPop { viewModel.clearPendingResult() }

    val loaded = resultsData is Loadable.Loaded
    val results = resultsData.valueOrNull().orEmpty()
    val today = remember { LocalDate.now(AppClock.clock) }

    val grouped = remember(results, today) { results.groupByFilter(today) }

    var section by remember { mutableStateOf(ExamResultFilter.Pending) }
    // A section picked in the header's drop-down, for the pager to scroll to.
    var requestedSection by remember { mutableStateOf<ExamResultFilter?>(null) }

    var detailId by remember { mutableStateOf<String?>(null) }
    var confirmingReject by remember { mutableStateOf(false) }
    var acceptInFlight by remember { mutableStateOf(false) }
    var outcome by remember { mutableStateOf<SheetOutcome?>(null) }
    val detailResult = detailId?.let { id -> results.firstOrNull { it.identity() == id } }

    LaunchedEffect(pendingResultId, resultsData, resultsByCareer, statusByCareer, view) {
        val targetId = pendingResultId ?: return@LaunchedEffect
        val inCurrent = results.firstOrNull { it.applicationListId == targetId }
        if (inCurrent != null) {
            confirmingReject = false
            outcome = null
            detailId = inCurrent.identity()
            viewModel.clearPendingResult()
            return@LaunchedEffect
        }
        val otherEntry = resultsByCareer.entries.firstOrNull { (_, loadable) ->
            loadable.valueOrNull()?.any { it.applicationListId == targetId } == true
        }
        if (otherEntry != null) {
            if (view?.id != otherEntry.key) {
                viewModel.showCareer(otherEntry.key)
            }
            return@LaunchedEffect
        }
        val currentDone = resultsData is Loadable.Loaded ||
            (view?.id?.let { statusByCareer[it] is SyncStatus.Failed } == true)
        val openDone = view?.openCareers.orEmpty().all { career ->
            resultsByCareer[career.id] is Loadable.Loaded || statusByCareer[career.id] is SyncStatus.Failed
        }
        if (currentDone && openDone) {
            viewModel.clearPendingResult()
        }
    }

    val page = when {
        outcome != null -> EsitiSheetPage.Result
        detailResult == null -> EsitiSheetPage.Root
        confirmingReject -> EsitiSheetPage.ConfirmReject
        else -> EsitiSheetPage.Detail
    }

    val acceptedMsg = stringResource(R.string.exam_results_accepted)
    val rejectedMsg = stringResource(R.string.exam_results_rejected)
    val operationFailedMsg = stringResource(R.string.exam_results_operation_failed)

    run {
        LaunchedEffect(viewModel) {
            viewModel.events.collectLatest { event ->
                when (event) {
                    ExamResultEvent.AcceptSucceeded -> {
                        confirmingReject = false
                        detailId = null
                        outcome = SheetOutcome.Success(acceptedMsg)
                    }

                    ExamResultEvent.RejectSucceeded -> {
                        confirmingReject = false
                        detailId = null
                        outcome = SheetOutcome.Success(rejectedMsg)
                    }

                    is ExamResultEvent.Failed ->
                        outcome = SheetOutcome.Error(operationFailedMsg, event.cause)
                }
            }
        }

        // While the detail slides out its id is already cleared; keep its header readable.
        val shownDetail = rememberLastNonNull(detailResult)

        SheetPager(
            page = page,
            depth = { it.depth },
            backTo = when (page) {
                EsitiSheetPage.Result -> when {
                    detailResult == null -> EsitiSheetPage.Root
                    confirmingReject -> EsitiSheetPage.ConfirmReject
                    else -> EsitiSheetPage.Detail
                }
                EsitiSheetPage.ConfirmReject -> EsitiSheetPage.Detail
                EsitiSheetPage.Detail -> EsitiSheetPage.Root
                EsitiSheetPage.Root -> null
            },
            onBack = {
                when {
                    outcome != null -> outcome = null
                    confirmingReject -> confirmingReject = false
                    else -> detailId = null
                }
            },
            key = { target ->
                when (target) {
                    EsitiSheetPage.Root -> "root"
                    EsitiSheetPage.Detail -> "detail"
                    EsitiSheetPage.ConfirmReject -> "confirm_reject"
                    EsitiSheetPage.Result -> "result"
                }
            },
            header = { target ->
                SheetHeaderSpec(
                    title = when (target) {
                        EsitiSheetPage.Root -> stringResource(R.string.exam_results_title)
                        EsitiSheetPage.Detail -> shownDetail?.displayTitle()
                            ?: stringResource(R.string.exam_results_title)
                        EsitiSheetPage.ConfirmReject -> stringResource(R.string.exam_results_confirm_reject_title)
                        EsitiSheetPage.Result -> stringResource(
                            if (acceptInFlight) R.string.exam_results_result_accept_title
                            else R.string.exam_results_result_reject_title,
                        )
                    },
                    subtitle = when (target) {
                        EsitiSheetPage.Result -> shownDetail?.displayTitle()
                            ?: stringResource(R.string.exam_results_title)
                        EsitiSheetPage.Root -> when {
                            !loaded -> null
                            view?.isClosed == true -> closedCareerSubtitle()
                            else -> sectionSummary(section, grouped)
                        }
                        EsitiSheetPage.Detail -> shownDetail?.let { result ->
                            result.acknowledgmentDeadline
                                ?.takeIf { result.requiresStudentDecision(today) }
                                ?.let {
                                    stringResource(
                                        R.string.exam_results_decide_by_date,
                                        it.format(ShortDateFormat)
                                    )
                                }
                                ?: result.examDateTime?.let {
                                    stringResource(
                                        R.string.exam_results_taken_on_date,
                                        it.toLocalDate().format(ShortDateFormat),
                                    )
                                }
                                ?: result.grade.spelledOut()
                        }

                        EsitiSheetPage.ConfirmReject -> shownDetail?.displayTitle()
                    },
                    showBack = target != EsitiSheetPage.Result,
                    trailing = if (target == EsitiSheetPage.Root && loaded && view?.several == true && grouped.values.any { it.isNotEmpty() }) {
                        {
                            SheetHeaderActions {
                                SheetFilterDropdown(
                                    options = ExamResultFilter.entries,
                                    selected = section,
                                    onSelect = { requestedSection = it },
                                    label = { stringResource(it.labelRes) },
                                    count = { grouped[it].orEmpty().size },
                                    modifier = Modifier.testTag(ExamResultsTestTags.FILTER),
                                )
                            }
                        }
                    } else {
                        null
                    },
                )
            },
        ) { target ->
            when (target) {
                EsitiSheetPage.Root -> SheetBody(
                    results = resultsByCareer,
                    statuses = statusByCareer,
                    today = today,
                    onRetry = viewModel::refresh,
                    onSectionChange = { section = it },
                    requestedSection = requestedSection,
                    onSectionRequestHandled = { requestedSection = null },
                    onOpenDetail = { detailId = it.identity() },
                    view = view,
                    todo = todo,
                    onShowCareer = viewModel::showCareer,
                )

                EsitiSheetPage.Detail -> shownDetail?.let { result ->
                    EsitoDetailPage(
                        result = result,
                        decisionPending = result.requiresStudentDecision(today),
                        inProgress = (actionState as? ExamResultActionState.InProgress)
                            ?.applicationListId == result.applicationListId,
                        acceptInFlight = acceptInFlight,
                        actionEnabled = actionState is ExamResultActionState.Idle && view?.isClosed != true,
                        onAccept = {
                            acceptInFlight = true
                            viewModel.accept(result)
                        },
                        onRequestReject = { confirmingReject = true },
                    )
                }

                EsitiSheetPage.ConfirmReject -> shownDetail?.let { result ->
                    RejectConfirmPage(
                        result = result,
                        onKeep = { confirmingReject = false },
                        onConfirm = {
                            confirmingReject = false
                            acceptInFlight = false
                            viewModel.reject(result)
                        },
                    )
                }

                EsitiSheetPage.Result -> outcome?.let { current ->
                    SheetResultPage(outcome = current, onDismiss = { outcome = null })
                }
            }
        }
    }
}

/** Pages of the esiti pager; [depth] orders the forward/backward page transition. */
private sealed interface EsitiSheetPage {
    val depth: Int

    data object Root : EsitiSheetPage {
        override val depth = 0
    }

    data object Detail : EsitiSheetPage {
        override val depth = 1
    }

    /** Rifiuta-esito confirmation, pushed over the detail. */
    data object ConfirmReject : EsitiSheetPage {
        override val depth = 2
    }

    /** Accept/reject outcome, shown as a dedicated result page. */
    data object Result : EsitiSheetPage {
        override val depth = 1
    }
}

/**
 * applicationListId is unique per booking row; outcomes without one (never actionable)
 * fall back to the call key.
 */
private fun ExamResult.identity(): String =
    applicationListId?.toString()
        ?: "${key.courseOfStudyId}-${key.activityId}-${key.callId}"

@Composable
private fun ExamResult.displayTitle(): String =
    activityDescription ?: stringResource(R.string.exam_results_exam_fallback)

/** The header subtitle for the visible section: how full it is. */
@Composable
private fun sectionSummary(
    section: ExamResultFilter,
    grouped: Map<ExamResultFilter, List<ExamResult>>,
): String? {
    val count = grouped[section].orEmpty().size
    return when (section) {
        ExamResultFilter.Pending -> when (count) {
            0 -> stringResource(R.string.exam_results_summary_pending_none)
            1 -> stringResource(R.string.exam_results_summary_pending_one)
            else -> stringResource(R.string.exam_results_summary_pending_other, count)
        }

        ExamResultFilter.Archived -> when (count) {
            0 -> stringResource(R.string.exam_results_summary_archived_none)
            1 -> stringResource(R.string.exam_results_summary_archived_one)
            else -> stringResource(R.string.exam_results_summary_archived_other, count)
        }
    }
}


/**
 * Root feed body: one page per career, swiped through or picked in the career switch below, each
 * a first-load failure page with retry, a minimum-duration loading indicator so quick fetches
 * don't flash it, the all-empty message, or the In sospeso / Archiviati feed. A closed career has
 * nothing to decide: its closed state replaces both the all-empty message and In sospeso.
 */
@Composable
private fun SheetBody(
    results: Map<CareerId, Loadable<List<ExamResult>>>,
    statuses: Map<CareerId, SyncStatus>,
    today: LocalDate,
    onRetry: () -> Unit,
    onSectionChange: (ExamResultFilter) -> Unit,
    requestedSection: ExamResultFilter?,
    onSectionRequestHandled: () -> Unit,
    onOpenDetail: (ExamResult) -> Unit,
    view: CareerInView?,
    todo: Map<CareerId, Int>,
    onShowCareer: (CareerId) -> Unit,
) {
    Column(
        modifier = Modifier
            .testTag(ExamResultsTestTags.ROOT)
            .fillSheetPage(),
    ) {
        SavedDataNotice(SavedData.EXAM_RESULTS)
        if (view == null) {
            CareerResults(
                loaded = false,
                grouped = emptyMap(),
                today = today,
                syncStatus = SyncStatus.Idle,
                onRetry = onRetry,
                onSectionChange = onSectionChange,
                requestedSection = requestedSection,
                onSectionRequestHandled = onSectionRequestHandled,
                onOpenDetail = onOpenDetail,
                view = null,
                inView = true,
                modifier = Modifier.fillSheetPage(),
            )
        } else {
            val pager = rememberCareerPagerState(view, onShowCareer)
            CareerPager(pager, Modifier.sheetBodyWeight(this).fillMaxWidth()) { page ->
                val loadable = results[page.id] ?: Loadable.NotYetLoaded
                val grouped = remember(loadable, today) { loadable.valueOrNull().orEmpty().groupByFilter(today) }
                CareerResults(
                    loaded = loadable is Loadable.Loaded,
                    grouped = grouped,
                    today = today,
                    syncStatus = statuses[page.id] ?: SyncStatus.Idle,
                    onRetry = onRetry,
                    onSectionChange = onSectionChange,
                    requestedSection = requestedSection,
                    onSectionRequestHandled = onSectionRequestHandled,
                    onOpenDetail = onOpenDetail,
                    view = page,
                    inView = page.id == view.id,
                    modifier = Modifier.fillSheetPage(),
                )
            }
            if (view.several) {
                CareerSwitch(
                    state = pager,
                    todo = todo,
                    modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 24.dp),
                )
            }
        }
    }
}

/**
 * One career's page. Only the career in view ([inView]) reports its section to the header and
 * takes a section picked there.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun CareerResults(
    loaded: Boolean,
    grouped: Map<ExamResultFilter, List<ExamResult>>,
    today: LocalDate,
    syncStatus: SyncStatus,
    onRetry: () -> Unit,
    onSectionChange: (ExamResultFilter) -> Unit,
    requestedSection: ExamResultFilter?,
    onSectionRequestHandled: () -> Unit,
    onOpenDetail: (ExamResult) -> Unit,
    view: CareerInView?,
    inView: Boolean,
    modifier: Modifier = Modifier,
) {
    val failure = syncStatus as? SyncStatus.Failed
    val showLoading = rememberMinDurationLoading(loading = !loaded)
    val settled = loaded && !showLoading

    val showsList = settled && grouped.values.any { it.isNotEmpty() }

    Box(
        modifier = if (showsList) modifier.fillSheetPage() else modifier.fillSheetState(),
        contentAlignment = Alignment.Center,
    ) {
        when {
            failure != null && !loaded -> SheetMessage(
                icon = Icons.Outlined.CloudOff,
                title = stringResource(R.string.common_error_title),
                body = stringResource(failure.cause.friendlyMessage()),
                action = {
                    val haptic = rememberHapticManager()
                    RetryButton(
                        onClick = {
                            haptic.tap()
                            onRetry()
                        }
                    )
                },
                modifier = Modifier.testTag(ExamResultsTestTags.STATE_ERROR),
            )

            !settled -> SheetLoadingIndicator(
                label = stringResource(R.string.exam_results_loading),
                modifier = Modifier.testTag(ExamResultsTestTags.STATE_LOADING),
            )

            grouped.values.all { it.isEmpty() } && view?.isClosed == true -> ClosedCareerMessage(
                view = view,
                icon = Icons.AutoMirrored.Outlined.Grading,
                body = stringResource(R.string.exam_results_closed),
                modifier = Modifier.testTag(ExamResultsTestTags.STATE_EMPTY),
            )

            grouped.values.all { it.isEmpty() } -> SheetMessage(
                icon = Icons.AutoMirrored.Outlined.Grading,
                title = stringResource(R.string.exam_results_no_results),
                body = stringResource(R.string.exam_results_no_results_body),
                modifier = Modifier.testTag(ExamResultsTestTags.STATE_EMPTY),
            )

            else -> if (view?.several == true) {
                EsitiMenuFeed(
                    grouped = grouped,
                    today = today,
                    onSectionChange = onSectionChange,
                    requestedSection = requestedSection,
                    onSectionRequestHandled = onSectionRequestHandled,
                    onOpenDetail = onOpenDetail,
                    closedView = view.takeIf { it.isClosed },
                    inView = inView,
                )
            } else {
                EsitiSingleCareerPager(
                    grouped = grouped,
                    today = today,
                    onSectionChange = onSectionChange,
                    onOpenDetail = onOpenDetail,
                    closedView = view?.takeIf { it.isClosed },
                    inView = inView,
                )
            }
        }
    }
}

/**
 * Multi-career In sospeso / Archiviati feed, landing on In sospeso when it has anything and on
 * Archiviati otherwise. While its career is [inView] the section shown is reported upward for the
 * header subtitle and drop-down, and a section picked in the drop-down ([requestedSection]) fades
 * in.
 */
@Composable
private fun EsitiMenuFeed(
    grouped: Map<ExamResultFilter, List<ExamResult>>,
    today: LocalDate,
    onSectionChange: (ExamResultFilter) -> Unit,
    requestedSection: ExamResultFilter?,
    onSectionRequestHandled: () -> Unit,
    onOpenDetail: (ExamResult) -> Unit,
    closedView: CareerInView?,
    inView: Boolean,
) {
    val filters = ExamResultFilter.entries
    val initialPage = remember(grouped, closedView) {
        if (closedView != null) filters.indexOf(ExamResultFilter.Archived)
        else filters.indexOfFirst { grouped[it].orEmpty().isNotEmpty() }.coerceAtLeast(0)
    }
    var current by rememberSaveable(closedView?.id) { mutableStateOf(filters[initialPage]) }

    LaunchedEffect(current, inView) { if (inView) onSectionChange(current) }
    LaunchedEffect(requestedSection, inView) {
        val target = requestedSection?.takeIf { inView } ?: return@LaunchedEffect
        current = target
        onSectionRequestHandled()
    }

    // The filter is a menu, not tabs: the body fades through instead of sliding sideways.
    val motion = MaterialTheme.motionScheme

    Column(
        modifier = Modifier
            .testTag(ExamResultsTestTags.STATE_CONTENT)
            .fillSheetPage(),
    ) {
        AnimatedContent(
            targetState = current,
            transitionSpec = {
                (fadeIn(motion.defaultEffectsSpec()) + scaleIn(motion.defaultSpatialSpec(), initialScale = 0.96f)) togetherWith
                    fadeOut(motion.fastEffectsSpec())
            },
            contentAlignment = Alignment.TopStart,
            label = "esiti_filter",
            modifier = Modifier.fillSheetPage(),
        ) { filter ->
            EsitiFilterList(
                filter = filter,
                items = grouped[filter].orEmpty(),
                today = today,
                onOpenDetail = onOpenDetail,
                closedView = closedView,
            )
        }
    }
}

/**
 * Single-career two-tab feed pager with the classic segmented switch pinned beneath, landing on
 * In sospeso when it has anything and on Archiviati otherwise.
 */
@Composable
private fun EsitiSingleCareerPager(
    grouped: Map<ExamResultFilter, List<ExamResult>>,
    today: LocalDate,
    onSectionChange: (ExamResultFilter) -> Unit,
    onOpenDetail: (ExamResult) -> Unit,
    closedView: CareerInView?,
    inView: Boolean,
) {
    val filters = ExamResultFilter.entries
    val filterLabels = filters.associateWith { stringResource(it.labelRes) }
    val initialPage = remember(grouped, closedView) {
        if (closedView != null) filters.indexOf(ExamResultFilter.Archived)
        else filters.indexOfFirst { grouped[it].orEmpty().isNotEmpty() }.coerceAtLeast(0)
    }
    val pagerState = rememberPagerState(initialPage = initialPage) { filters.size }
    val scope = rememberCoroutineScope()
    val haptic = rememberHapticManager()
    val flingBehavior = PagerDefaults.flingBehavior(
        state = pagerState,
        snapAnimationSpec = tween(durationMillis = 350, easing = FastOutSlowInEasing),
    )

    LaunchedEffect(pagerState.targetPage, inView) {
        if (inView) onSectionChange(filters[pagerState.targetPage])
    }

    Column(
        modifier = Modifier
            .testTag(ExamResultsTestTags.STATE_CONTENT)
            .fillSheetPage(),
    ) {
        HorizontalPager(
            state = pagerState,
            flingBehavior = flingBehavior,
            overscrollEffect = null,
            modifier = Modifier
                .sheetBodyWeight(this)
                .fillMaxWidth(),
            verticalAlignment = Alignment.Top,
        ) { page ->
            val filter = filters[page]
            EsitiFilterList(
                filter = filter,
                items = grouped[filter].orEmpty(),
                today = today,
                onOpenDetail = onOpenDetail,
                closedView = closedView,
            )
        }

        Box(
            modifier = Modifier
                .testTag(ExamResultsTestTags.FILTER)
                .fillMaxWidth()
                .padding(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 24.dp)
                .background(MaterialTheme.colorScheme.surfaceContainerHigh, RoundedCornerShape(100)),
        ) {
            SegmentedSwitch(
                options = filters,
                selected = filters[pagerState.targetPage],
                onSelected = { filter ->
                    haptic.tap()
                    scope.launch { pagerState.animateScrollToPage(filters.indexOf(filter)) }
                },
                label = { filterLabels.getValue(it) },
            )
        }
    }
}

@Composable
private fun EsitiFilterList(
    filter: ExamResultFilter,
    items: List<ExamResult>,
    today: LocalDate,
    onOpenDetail: (ExamResult) -> Unit,
    closedView: CareerInView?,
) {
    if (filter == ExamResultFilter.Pending && closedView != null) {
        Box(modifier = Modifier.fillSheetPage()) {
            EmptyState(
                icon = filter.emptyIcon(),
                title = closedCareerTitle(closedView),
                body = stringResource(R.string.exam_results_closed),
            )
        }
    } else if (items.isEmpty()) {
        Box(modifier = Modifier.fillSheetPage()) {
            EmptyState(
                icon = filter.emptyIcon(),
                title = filter.emptyTitle(),
                body = filter.emptyBody(),
            )
        }
    } else {
        LazyColumn(
            modifier = Modifier
                .fillSheetPage()
                .padding(horizontal = 16.dp)
                .sheetScrollClip(aboveFooter = true),
            contentPadding = PaddingValues(top = 4.dp, bottom = 16.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            itemsIndexed(
                items,
                key = { _, result -> "${filter.name}_${result.identity()}" },
            ) { _, result ->
                if (filter == ExamResultFilter.Pending) {
                    PendingResultRow(
                        result = result,
                        today = today,
                        onClick = { onOpenDetail(result) },
                        modifier = Modifier.testTag(ExamResultsTestTags.item(result.identity())),
                    )
                } else {
                    ArchivedResultRow(
                        result = result,
                        onClick = { onOpenDetail(result) },
                        modifier = Modifier.testTag(ExamResultsTestTags.item(result.identity())),
                    )
                }
            }
        }
    }
}

private fun ExamResultFilter.emptyIcon(): ImageVector = when (this) {
    ExamResultFilter.Pending -> Icons.Outlined.TaskAlt
    ExamResultFilter.Archived -> Icons.AutoMirrored.Outlined.Grading
}

@Composable
private fun ExamResultFilter.emptyTitle(): String = stringResource(
    when (this) {
        ExamResultFilter.Pending -> R.string.exam_results_empty_pending_title
        ExamResultFilter.Archived -> R.string.exam_results_empty_archived_title
    },
)

@Composable
private fun ExamResultFilter.emptyBody(): String = stringResource(
    when (this) {
        ExamResultFilter.Pending -> R.string.exam_results_empty_pending_body
        ExamResultFilter.Archived -> R.string.exam_results_empty_archived_body
    },
)


/**
 * An outcome still waiting for the student's choice, as a standalone card: the grade
 * polygon leads and the subtitle says what's asked, folding in the countdown when a
 * deadline exists — "Decidi entro" stays in the normal supporting color and only the
 * deadline itself (oggi / domani / N giorni) carries the urgent brand red.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun PendingResultRow(
    result: ExamResult,
    today: LocalDate,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    Surface(
        modifier = modifier.fillMaxWidth(),
        color = scheme.surfaceContainer,
        shape = RoundedCornerShape(20.dp),
    ) {
        Row(
            modifier = Modifier
                .clickable(onClick = { haptic.tap(); onClick() })
                .padding(14.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            ExamGradeBadge(
                grade = result.grade,
                size = 52.dp,
                style = MaterialTheme.typography.titleMediumEmphasized,
                showDenominator = false,
            )
            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(2.dp),
            ) {
                Text(
                    text = result.displayTitle(),
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                result.acknowledgmentDeadline?.let { deadline ->
                    val daysLeft = ChronoUnit.DAYS.between(today, deadline)
                    Text(
                        text = buildAnnotatedString {
                            append(stringResource(R.string.exam_results_decide_by) + " ")
                            withStyle(SpanStyle(color = scheme.accentText())) {
                                append(deadlineLabel(daysLeft))
                            }
                        },
                        style = MaterialTheme.typography.bodySmall,
                        color = scheme.onSurfaceVariant,
                        fontWeight = FontWeight.SemiBold,
                    )
                }
            }
        }
    }
}

@Composable
private fun deadlineLabel(daysLeft: Long): String = when {
    daysLeft <= 0L -> stringResource(R.string.exam_results_deadline_today)
    daysLeft == 1L -> stringResource(R.string.exam_results_deadline_tomorrow)
    else -> stringResource(R.string.exam_results_deadline_days, daysLeft.toInt())
}

/**
 * Register row for an already-settled outcome: same card and grade polygon as the pending
 * ones, with a plain-language subtitle of what happened to it.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun ArchivedResultRow(
    result: ExamResult,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    Surface(
        modifier = modifier.fillMaxWidth(),
        color = scheme.surfaceContainer,
        shape = RoundedCornerShape(20.dp),
    ) {
        Row(
            modifier = Modifier
                .clickable(onClick = { haptic.tap(); onClick() })
                .padding(14.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            ExamGradeBadge(
                grade = result.grade,
                size = 52.dp,
                style = MaterialTheme.typography.titleMediumEmphasized,
                showSubtitle = false,
            )
            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(2.dp),
            ) {
                Text(
                    text = result.displayTitle(),
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                result.archivedSubtitle()?.let { supporting ->
                    Text(
                        text = supporting,
                        style = MaterialTheme.typography.bodySmall,
                        color = scheme.onSurfaceVariant,
                    )
                }
            }
        }
    }
}

/**
 * What became of a published outcome, in a readable line: the student's choice when they
 * made one, otherwise when the exam was taken.
 */
@Composable
private fun ExamResult.archivedSubtitle(): String? =
    acknowledgment.choiceLabel()
        ?: examDateTime?.let {
            stringResource(
                R.string.exam_results_taken_on_date,
                it.toLocalDate().format(MediumDateFormat),
            )
        }

/**
 * Only states the student actively produced are worth a word; everything else is just
 * a published grade.
 */
@Composable
private fun AcknowledgmentStatus.choiceLabel(): String? = when (this) {
    AcknowledgmentStatus.Accepted -> stringResource(R.string.exam_results_choice_accepted)
    AcknowledgmentStatus.Rejected -> stringResource(R.string.exam_results_choice_rejected)
    else -> null
}

/**
 * The moment of truth: the grade fills the stage in its outcome shape — the "/30" tucked
 * inside it as a smaller symbol — with the facts wrapped in cards beneath (sitting date,
 * teacher's note, the student's recorded choice) and, while a decision is open, the
 * connected reject/accept pair pinned at the bottom.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun EsitoDetailPage(
    result: ExamResult,
    decisionPending: Boolean,
    inProgress: Boolean,
    acceptInFlight: Boolean,
    actionEnabled: Boolean,
    onAccept: () -> Unit,
    onRequestReject: () -> Unit,
) {
    Column(
        modifier = Modifier
            .fillSheetPage()
            .padding(bottom = 24.dp),
    ) {
        Column(
            modifier = Modifier
                .sheetBodyWeight(this)
                .fillMaxWidth()
                .padding(horizontal = 24.dp)
                .sheetScrollClip(aboveFooter = decisionPending)
                .verticalScroll(rememberScrollState()),
        ) {
            Spacer(Modifier.height(8.dp))
            Box(
                modifier = Modifier.fillMaxWidth(),
                contentAlignment = Alignment.Center,
            ) {
                ExamGradeBadge(
                    grade = result.grade,
                    size = 112.dp,
                    style = if (result.grade.shortLabel().length <= 3) {
                        MaterialTheme.typography.displaySmallEmphasized
                    } else {
                        MaterialTheme.typography.headlineMediumEmphasized
                    },
                    showDenominator = true,
                )
            }

            Spacer(Modifier.height(24.dp))

            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                result.examDateTime?.let {
                    DetailFactCard(
                        icon = Icons.Outlined.CalendarMonth,
                        label = stringResource(R.string.exam_results_taken_on_label),
                        value = it.toLocalDate().format(FullDateFormat).replaceFirstChar { c ->
                            c.titlecase(LocalLocale.current.platformLocale)
                        },
                    )
                }
                result.publishedNote?.takeIf { it.isNotBlank() }?.let {
                    DetailFactCard(
                        icon = Icons.AutoMirrored.Outlined.Notes,
                        label = stringResource(R.string.exam_results_teacher_note_label),
                        value = it,
                    )
                }
                result.acknowledgment.choiceLabel()?.let {
                    DetailFactCard(
                        icon = Icons.Outlined.TaskAlt,
                        label = stringResource(R.string.exam_results_your_choice_label),
                        value = it,
                    )
                }
            }

            Spacer(Modifier.height(if (decisionPending) 20.dp else 8.dp))
        }

        if (decisionPending) {
            DecisionActionRow(
                inProgress = inProgress,
                acceptInFlight = acceptInFlight,
                enabled = actionEnabled,
                onAccept = onAccept,
                onRequestReject = onRequestReject,
                modifier = Modifier.padding(horizontal = 16.dp),
            )
        }
    }
}

/**
 * Connected pair: the secondary-tinted half opens the reject confirmation, the wider brand
 * half accepts — same arrangement as the booked-exam and appointment sheets, mirrored.
 * Whichever half owns the in-flight action swaps to a spinner.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun DecisionActionRow(
    inProgress: Boolean,
    acceptInFlight: Boolean,
    enabled: Boolean,
    onAccept: () -> Unit,
    onRequestReject: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val dark = LocalDarkTheme.current
    val brandBg = if (dark) scheme.primaryContainer else scheme.primary
    val brandFg = if (dark) scheme.onPrimaryContainer else scheme.onPrimary
    val haptic = rememberHapticManager()

    Row(
        modifier = modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        FilledTonalButton(
            onClick = { haptic.tap(); onRequestReject() },
            enabled = enabled,
            modifier = Modifier
                .testTag(ExamResultsTestTags.REJECT_BUTTON)
                .weight(1f)
                .height(56.dp),
            shape = ButtonGroupDefaults.connectedLeadingButtonShape,
            colors = ButtonDefaults.filledTonalButtonColors(
                containerColor = scheme.surfaceContainerHighest,
                contentColor = scheme.onSurface,
                disabledContainerColor = scheme.surfaceContainerHighest.copy(alpha = 0.55f),
                disabledContentColor = scheme.onSurface.copy(alpha = 0.55f),
            ),
        ) {
            if (inProgress && !acceptInFlight) {
                CircularProgressIndicator(
                    modifier = Modifier.size(20.dp),
                    strokeWidth = 2.5.dp,
                    color = scheme.onSurface,
                )
            } else {
                Icon(
                    imageVector = Icons.Rounded.Close,
                    contentDescription = null,
                    modifier = Modifier.size(20.dp),
                )
                Spacer(Modifier.width(8.dp))
                Text(stringResource(R.string.exam_results_reject), fontWeight = FontWeight.SemiBold)
            }
        }
        Button(
            onClick = { haptic.tap(); onAccept() },
            enabled = enabled,
            modifier = Modifier
                .testTag(ExamResultsTestTags.ACCEPT_BUTTON)
                .weight(1.4f)
                .height(56.dp),
            shape = ButtonGroupDefaults.connectedTrailingButtonShape,
            colors = ButtonDefaults.buttonColors(
                containerColor = brandBg,
                contentColor = brandFg,
                disabledContainerColor = brandBg.copy(alpha = 0.55f),
                disabledContentColor = brandFg.copy(alpha = 0.55f),
            ),
        ) {
            if (inProgress && acceptInFlight) {
                CircularProgressIndicator(
                    modifier = Modifier.size(20.dp),
                    strokeWidth = 2.5.dp,
                    color = brandFg,
                )
            } else {
                Icon(
                    imageVector = Icons.Rounded.Check,
                    contentDescription = null,
                    modifier = Modifier.size(20.dp),
                )
                Spacer(Modifier.width(8.dp))
                Text(stringResource(R.string.exam_results_accept), fontWeight = FontWeight.SemiBold)
            }
        }
    }
}

/**
 * Reject-esito confirmation in the sheet's own page language: body copy spelling out the
 * grade being refused and its consequences, then the connected action pair — the safe
 * Annulla trails wide on the brand fill (the recommended way out), while the destructive
 * Conferma leads smaller on the neutral tonal. Confirming returns to the detail page,
 * whose Rifiuta button carries the in-flight spinner; success pops the pager to the feed.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun RejectConfirmPage(
    result: ExamResult,
    onKeep: () -> Unit,
    onConfirm: () -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    val dark = LocalDarkTheme.current
    val brandBg = if (dark) scheme.primaryContainer else scheme.primary
    val brandFg = if (dark) scheme.onPrimaryContainer else scheme.onPrimary

    Column(Modifier.fillSheetPage()) {
        Column(
            modifier = Modifier
                .sheetBodyWeight(this)
                .fillMaxWidth()
                .verticalScroll(rememberScrollState()),
        ) {
            Text(
                text = stringResource(
                    R.string.exam_results_reject_confirm_body,
                    result.grade.spelledOut(),
                    result.displayTitle(),
                ),
                style = MaterialTheme.typography.bodyMedium,
                color = scheme.onSurfaceVariant,
                modifier = Modifier.padding(horizontal = 24.dp),
            )
        }
        val haptic = rememberHapticManager()
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(start = 16.dp, end = 16.dp, top = 20.dp, bottom = 24.dp),
            horizontalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            FilledTonalButton(
                onClick = { haptic.tap(); onConfirm() },
                modifier = Modifier
                    .testTag(ExamResultsTestTags.REJECT_CONFIRM)
                    .weight(1f)
                    .height(56.dp),
                shape = ButtonGroupDefaults.connectedLeadingButtonShape,
                colors = ButtonDefaults.filledTonalButtonColors(
                    containerColor = scheme.surfaceContainerHighest,
                    contentColor = scheme.onSurface,
                ),
            ) {
                Text(stringResource(R.string.common_confirm), fontWeight = FontWeight.SemiBold)
            }
            Button(
                onClick = { haptic.tap(); onKeep() },
                modifier = Modifier
                    .testTag(ExamResultsTestTags.REJECT_KEEP)
                    .weight(1.4f)
                    .height(56.dp),
                shape = ButtonGroupDefaults.connectedTrailingButtonShape,
                colors = ButtonDefaults.buttonColors(
                    containerColor = brandBg,
                    contentColor = brandFg,
                ),
            ) {
                Text(stringResource(R.string.common_cancel), fontWeight = FontWeight.SemiBold)
            }
        }
    }
}

/** The grade in words, like on the verbale. */
@Composable
private fun ExamGrade.spelledOut(): String = when (this) {
    is ExamGrade.Numeric -> when {
        value >= 31 -> stringResource(R.string.exam_results_grade_thirty_cum_laude)
        else -> stringResource(R.string.exam_results_grade_out_of_thirty, gradeWord(value))
    }

    ExamGrade.Passed -> stringResource(R.string.exam_results_grade_passed)
    ExamGrade.NotPassed -> stringResource(R.string.exam_results_grade_not_passed)
    ExamGrade.Withdrew -> stringResource(R.string.exam_results_grade_withdrew)
    ExamGrade.Absent -> stringResource(R.string.exam_results_grade_absent)
    ExamGrade.Unknown -> stringResource(R.string.exam_results_grade_unavailable)
}

/**
 * The spelled-out word for a numeric grade in 18..30, drawn from the `grade_words` array
 * (index 0 = 18); out-of-range grades fall back to the digits.
 */
@Composable
private fun gradeWord(value: Int): String {
    val words = stringArrayResource(R.array.grade_words)
    return words.getOrNull(value - 18) ?: value.toString()
}

@get:Composable
private val ShortDateFormat
    get() = DateTimeFormatter.ofPattern("d MMM", currentLocale())

@get:Composable
private val MediumDateFormat
    get() = DateTimeFormatter.ofPattern("d MMM yyyy", currentLocale())

@get:Composable
private val FullDateFormat
    get() = DateTimeFormatter.ofPattern("EEEE d MMMM yyyy", currentLocale())
