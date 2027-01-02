package it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowForward
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material.icons.automirrored.outlined.Notes
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.outlined.EmojiEvents
import androidx.compose.material.icons.outlined.History
import androidx.compose.material.icons.outlined.Repeat
import androidx.compose.material.icons.outlined.Schedule
import androidx.compose.material.icons.outlined.Timer
import androidx.compose.material.icons.rounded.ChevronRight
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ButtonGroupDefaults
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import it.attendance100.mybicocca.domain.model.account.AccountService
import it.attendance100.mybicocca.ui.component.modal.sheetBodyWeight
import it.attendance100.mybicocca.ui.component.modal.fillSheetState
import it.attendance100.mybicocca.ui.component.modal.fillSheetPage
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.core.state.valueOrNull
import it.attendance100.mybicocca.domain.model.elearning.course.CourseId
import it.attendance100.mybicocca.domain.model.elearning.quiz.AttemptId
import it.attendance100.mybicocca.domain.model.elearning.quiz.AttemptState
import it.attendance100.mybicocca.domain.model.elearning.quiz.BestGrade
import it.attendance100.mybicocca.domain.model.elearning.quiz.Quiz
import it.attendance100.mybicocca.domain.model.elearning.quiz.QuizAttempt
import it.attendance100.mybicocca.domain.model.elearning.quiz.countsDown
import it.attendance100.mybicocca.domain.model.elearning.quiz.endOf
import it.attendance100.mybicocca.domain.model.elearning.quiz.isOpen
import it.attendance100.mybicocca.domain.model.elearning.quiz.submitBy
import it.attendance100.mybicocca.domain.model.elearning.quiz.submitsByItself
import it.attendance100.mybicocca.domain.model.elearning.quiz.timeToAnswer
import it.attendance100.mybicocca.ui.component.feedback.LocalAppSnackbarController
import it.attendance100.mybicocca.ui.component.feedback.rememberMinDurationLoading
import it.attendance100.mybicocca.ui.component.modal.SheetConfirmPage
import it.attendance100.mybicocca.ui.component.modal.SheetLoadingIndicator
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec
import it.attendance100.mybicocca.ui.component.modal.SheetPager
import it.attendance100.mybicocca.ui.component.modal.rememberLastNonNull
import it.attendance100.mybicocca.ui.component.screen.LoadAfterSignIn
import it.attendance100.mybicocca.ui.component.text.HtmlBody
import it.attendance100.mybicocca.ui.navigation.route.SheetRoute
import it.attendance100.mybicocca.ui.component.modal.LocalSheetDismissControl
import it.attendance100.mybicocca.ui.component.modal.sheetScrollClip
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail.component.AttemptReviewContent
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail.component.AttemptWizard
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail.component.formatGradeValue
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail.component.timeWords
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail.ext.hasArrived
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail.state.AttemptUiState
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail.state.QuizDetailOneShotEvent
import it.attendance100.mybicocca.ui.screen.elearning.theme.CourseDetailTheme
import it.attendance100.mybicocca.ui.theme.LocalDarkTheme
import it.attendance100.mybicocca.ui.theme.LocalIsOnline
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collectLatest
import java.time.Duration
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

/**
 * The whole quiz lives in a single sheet entry: ModalSceneStrategy owns the container, this
 * drives an internal state machine on a [SheetPager] (one morphing header). Level 0 is the
 * overview (facts + start/resume); "Storico" pushes the attempt list; starting/resuming/
 * reviewing an attempt morphs the SAME sheet onto the question wizard or the read-only review,
 * with the header subtitle reading "Pagina X di Y" while a question page is up.
 *
 * Start, submit and close don't pop dialogs — they morph onto in-sheet confirm pages. Those pages put
 * the encouraged choice in the emphasized brand slot (the confirm page's keep slot): "Inizia tentativo"
 * on the start confirm, which says how long the attempt lasts, "Consegna" on the submit confirm,
 * "Continua" on the close confirm, whose exit leaves the attempt in
 * progress server-side. Mid-attempt the sheet locks and turns a stray dismissal (scrim tap,
 * swipe) into the "chiudere il quiz?" confirm via [LocalSheetDismissControl], and
 * refuses dismissal outright while loading or submitting. System back walks the in-sheet pages
 * up one level; on the attempt page the wizard's own deeper handlers (step back / close
 * confirm) win.
 *
 * The last live attempt and review are retained so the outgoing page still has data to render
 * while the page transition slides it away; the attempt-loading spinner is held for a minimum
 * duration so a fast start or review load doesn't flash it; and the confirm flags reset once
 * the attempt flow settles back to idle, so the next open starts clean on the overview.
 */
@Composable
fun QuizDetailPage(
    quizId: Int,
    courseId: Int,
    viewModel: QuizDetailViewModel = hiltViewModel<QuizDetailViewModel, QuizDetailViewModel.Factory>(
        key = "quiz-sheet-$quizId",
        creationCallback = { it.create(SheetRoute.QuizDetail(quizId = quizId, courseId = courseId)) },
    ),
) {
    val snackbar = LocalAppSnackbarController.current
    val operationFailed = stringResource(R.string.elearning_quiz_operation_failed)
    val attemptClosed = stringResource(R.string.elearning_quiz_attempt_closed)
    val submittedLate = stringResource(R.string.elearning_quiz_submitted_late)
    val notSubmitted = stringResource(R.string.elearning_quiz_not_submitted)
    val submitUnclear = stringResource(R.string.elearning_quiz_submit_unclear)
    val timeUpSubmitted = stringResource(R.string.elearning_quiz_time_up_submitted)
    val quizClosed = stringResource(R.string.elearning_quiz_closed)
    LaunchedEffect(viewModel) {
        viewModel.oneShotEvents.collectLatest { event ->
            when (event) {
                is QuizDetailOneShotEvent.AttemptStarted -> Unit
                is QuizDetailOneShotEvent.AttemptSubmitted -> Unit
                is QuizDetailOneShotEvent.AttemptClosed ->
                    snackbar.showError(attemptClosed, event.cause)
                is QuizDetailOneShotEvent.TimeUp ->
                    if (event.late) snackbar.showError(submittedLate) else snackbar.showInfo(timeUpSubmitted)
                is QuizDetailOneShotEvent.NotSubmitted -> snackbar.showError(notSubmitted)
                is QuizDetailOneShotEvent.Unclear -> snackbar.showError(submitUnclear, event.cause)
                is QuizDetailOneShotEvent.RefreshFailed ->
                    snackbar.showError(operationFailed, event.cause)
            }
        }
    }

    val quizLoadable by viewModel.quiz.collectAsStateWithLifecycle()
    val attemptsLoadable by viewModel.attempts.collectAsStateWithLifecycle()
    val bestGradeLoadable by viewModel.bestGrade.collectAsStateWithLifecycle()
    val attemptUi by viewModel.attemptUi.collectAsStateWithLifecycle()
    LoadAfterSignIn(AccountService.ELEARNING, unsent = attemptUi != AttemptUiState.Idle) { viewModel.pullToRefresh() }

    CourseDetailTheme(courseId = remember(courseId) { CourseId(courseId) }) {
        val quiz = quizLoadable.valueOrNull()
        val attempts = attemptsLoadable.valueOrNull().orEmpty().filterNot { it.previewMode }
        val bestGrade = bestGradeLoadable.valueOrNull()

        var showHistory by rememberSaveable { mutableStateOf(false) }
        var confirmStart by rememberSaveable { mutableStateOf(false) }
        var confirmSubmit by rememberSaveable { mutableStateOf(false) }
        var confirmClose by rememberSaveable { mutableStateOf(false) }

        val inProgress = attemptUi as? AttemptUiState.InProgress
        val reviewing = attemptUi as? AttemptUiState.Reviewing
        val lastInProgress = rememberLastNonNull(inProgress)
        val lastReview = rememberLastNonNull(reviewing?.review)

        val showAttemptLoading = rememberMinDurationLoading(
            attemptUi == AttemptUiState.Loading || attemptUi == AttemptUiState.Resuming
        )

        val page = when {
            // Once the time is up the attempt is submitted, whatever the student was asked.
            confirmSubmit && inProgress?.timeUp == false -> QuizSheetPage.ConfirmSubmit
            confirmClose && inProgress?.timeUp == false -> QuizSheetPage.ConfirmClose
            attemptUi is AttemptUiState.Submitting -> QuizSheetPage.Submitting
            attemptUi is AttemptUiState.Overdue -> QuizSheetPage.Overdue
            showAttemptLoading -> QuizSheetPage.AttemptLoading
            attemptUi is AttemptUiState.Reviewing -> QuizSheetPage.Review
            attemptUi is AttemptUiState.InProgress -> QuizSheetPage.Attempt
            confirmStart -> QuizSheetPage.ConfirmStart
            showHistory -> QuizSheetPage.History
            else -> QuizSheetPage.Overview
        }

        LaunchedEffect(attemptUi) {
            if (inProgress?.timeUp != false) {
                confirmSubmit = false
                confirmClose = false
            }
            if (attemptUi != AttemptUiState.Idle) confirmStart = false
        }

        // Most often the last answers arrive while the student reads the question.
        LaunchedEffect(confirmClose) { if (confirmClose) viewModel.onSaveDraft() }

        val currentAttempt = remember(attempts, lastInProgress) {
            attempts.firstOrNull { it.id == lastInProgress?.attemptId }
        }
        // E-Learning's own end also knows what the teacher changed for one student.
        val end = lastInProgress?.let { it.page.endsAt ?: currentAttempt?.let { attempt -> quiz?.endOf(attempt) } }
        var now by remember { mutableStateOf(viewModel.elearningNow()) }
        val currentEnd by rememberUpdatedState(end)
        val currentQuiz by rememberUpdatedState(quiz)
        LaunchedEffect(inProgress?.attemptId, confirmStart) {
            while (inProgress != null || confirmStart) {
                now = viewModel.elearningNow()
                // Every second, as the end or the clock may just have been put right.
                if (inProgress != null && currentEnd?.let { it <= now } == true) viewModel.onTimeUp()
                if (confirmStart && currentQuiz?.timeClose?.let { it <= now } == true) {
                    confirmStart = false
                    snackbar.showInfo(quizClosed)
                }
                delay(1_000)
            }
        }
        val reviewedAttempt = remember(attempts, lastReview) {
            attempts.firstOrNull { it.id == lastReview?.attemptId }
        }
        val totalPages = remember(currentAttempt?.layout) {
            currentAttempt?.layout?.split(',')?.count { it.trim() == "0" }?.takeIf { it > 0 }
        }
        val lastOverdue = rememberLastNonNull((attemptUi as? AttemptUiState.Overdue)?.attemptId)
        val overdueAttempt = remember(attempts, lastOverdue) { attempts.firstOrNull { it.id == lastOverdue } }
        // Read from the retained attempt so the outgoing attempt header keeps its page count.
        val attemptSubtitle = lastInProgress?.let {
            if (totalPages != null) {
                stringResource(R.string.elearning_quiz_page_of, it.page.pageIndex + 1, totalPages)
            } else {
                stringResource(R.string.elearning_quiz_page, it.page.pageIndex + 1)
            }
        }

        val control = LocalSheetDismissControl.current
        val attemptActive = rememberUpdatedState(attemptUi is AttemptUiState.InProgress)
        val busy = rememberUpdatedState(
            attemptUi is AttemptUiState.Submitting || attemptUi == AttemptUiState.Loading
        )
        val onConfirmDismiss = remember {
            {
                when {
                    attemptActive.value -> {
                        confirmClose = true
                        false
                    }

                    busy.value -> false
                    else -> true
                }
            }
        }
        SideEffect {
            control?.gesturesEnabled = !attemptActive.value && !busy.value
            control?.confirmDismiss = onConfirmDismiss
        }

        SheetPager(
            page = page,
            depth = { it.depth },
            backTo = when (page) {
                QuizSheetPage.ConfirmSubmit, QuizSheetPage.ConfirmClose -> QuizSheetPage.Attempt
                QuizSheetPage.Review, QuizSheetPage.Overdue -> if (showHistory) QuizSheetPage.History else QuizSheetPage.Overview
                QuizSheetPage.History, QuizSheetPage.ConfirmStart -> QuizSheetPage.Overview
                else -> null
            },
            onBack = {
                when (page) {
                    QuizSheetPage.ConfirmStart -> confirmStart = false
                    QuizSheetPage.ConfirmSubmit -> confirmSubmit = false
                    QuizSheetPage.ConfirmClose -> confirmClose = false
                    QuizSheetPage.Review, QuizSheetPage.Overdue -> viewModel.closeAttempt()
                    QuizSheetPage.History -> showHistory = false
                    else -> Unit
                }
            },
            modifier = Modifier.testTag(QuizDetailTestTags.ROOT),
            key = { it.key },
            header = { target ->
                val quizName = quiz?.name ?: stringResource(R.string.elearning_quiz_title)
                SheetHeaderSpec(
                    title = when (target) {
                        QuizSheetPage.Overview,
                        QuizSheetPage.AttemptLoading,
                        QuizSheetPage.Attempt,
                        QuizSheetPage.Submitting,
                        QuizSheetPage.Review -> quizName

                        QuizSheetPage.History -> stringResource(R.string.elearning_quiz_history)
                        QuizSheetPage.Overdue -> stringResource(R.string.elearning_quiz_overdue_title)
                        QuizSheetPage.ConfirmStart -> stringResource(R.string.elearning_quiz_confirm_start_title)
                        QuizSheetPage.ConfirmSubmit -> stringResource(R.string.elearning_quiz_confirm_submit_title)
                        QuizSheetPage.ConfirmClose -> stringResource(R.string.elearning_quiz_confirm_close_title)
                    },
                    subtitle = when (target) {
                        QuizSheetPage.Overview -> quiz?.let {
                            stringResource(R.string.elearning_quiz_header_overview, attemptsCountLabel(attempts.size))
                        }
                        QuizSheetPage.History -> attemptsCountLabel(attempts.size)
                        QuizSheetPage.AttemptLoading -> stringResource(R.string.elearning_quiz_loading_attempt)
                        QuizSheetPage.Attempt -> attemptSubtitle
                        QuizSheetPage.ConfirmStart -> quizName
                        QuizSheetPage.Submitting -> stringResource(R.string.elearning_quiz_submitting)
                        QuizSheetPage.Review -> reviewedAttempt
                            ?.let { stringResource(R.string.elearning_quiz_header_review_attempt, it.attemptNumber) }
                            ?: stringResource(R.string.elearning_quiz_header_review)
                        QuizSheetPage.Overdue,
                        QuizSheetPage.ConfirmSubmit,
                        QuizSheetPage.ConfirmClose -> (if (target == QuizSheetPage.Overdue) overdueAttempt else currentAttempt)
                            ?.let { stringResource(R.string.elearning_quiz_header_attempt_of, it.attemptNumber, quizName) }
                            ?: quizName
                    },
                    showBack = target != QuizSheetPage.AttemptLoading &&
                        target != QuizSheetPage.Attempt &&
                        target != QuizSheetPage.Submitting,
                )
            },
        ) { target ->
            when (target) {
                QuizSheetPage.Overview ->
                    if (quiz == null) {
                        SheetLoadingIndicator(
                            label = stringResource(R.string.elearning_quiz_loading),
                            modifier = Modifier
                                .fillSheetState()
                                .testTag(QuizDetailTestTags.STATE_LOADING),
                        )
                    } else {
                        QuizOverviewPage(
                            quiz = quiz,
                            attempts = attempts,
                            bestGrade = bestGrade,
                            now = remember(quiz, attempts) { viewModel.elearningNow() },
                            onStartAttempt = { confirmStart = true },
                            onResumeAttempt = { viewModel.resumeAttempt(AttemptId(it)) },
                            onSubmitOverdue = { viewModel.submitOverdue(AttemptId(it)) },
                            onShowHistory = { showHistory = true },
                            modifier = Modifier.testTag(QuizDetailTestTags.OVERVIEW),
                        )
                    }

                QuizSheetPage.History -> QuizHistoryPage(
                    attempts = attempts,
                    onResumeAttempt = { viewModel.resumeAttempt(AttemptId(it)) },
                    onReviewAttempt = { viewModel.viewReview(AttemptId(it)) },
                )

                QuizSheetPage.AttemptLoading ->
                    SheetLoadingIndicator(
                        label = stringResource(R.string.elearning_quiz_loading_attempt),
                        modifier = Modifier.fillSheetState(),
                    )

                QuizSheetPage.Attempt -> lastInProgress?.let { state ->
                    AttemptWizard(
                        state = state,
                        quiz = quiz,
                        attempt = currentAttempt,
                        end = end,
                        now = { now },
                        viewModel = viewModel,
                        onRequestSubmit = { confirmSubmit = true },
                        onRequestClose = { confirmClose = true },
                    )
                }

                QuizSheetPage.Overdue -> SheetConfirmPage(
                    body = overdueBody(quiz, overdueAttempt, remember(lastOverdue) { viewModel.elearningNow() }),
                    onConfirm = viewModel::closeAttempt,
                    onKeep = { lastOverdue?.let(viewModel::submitOverdue) },
                    modifier = Modifier.testTag(QuizDetailTestTags.OVERDUE),
                    confirmLabel = stringResource(R.string.common_exit),
                    keepLabel = stringResource(R.string.elearning_quiz_submit_attempt),
                )

                QuizSheetPage.Submitting ->
                    SheetLoadingIndicator(
                        label = stringResource(R.string.elearning_quiz_submitting),
                        modifier = Modifier.fillSheetState(),
                    )

                QuizSheetPage.Review -> lastReview?.let { review ->
                    AttemptReviewContent(
                        review = review,
                        onClose = viewModel::closeAttempt,
                    )
                }

                QuizSheetPage.ConfirmStart -> SheetConfirmPage(
                    body = quiz?.let { startBody(it, number = attempts.size + 1, now) }.orEmpty(),
                    onConfirm = { confirmStart = false },
                    onKeep = viewModel::onStartAttempt,
                    modifier = Modifier.testTag(QuizDetailTestTags.CONFIRM_START),
                    confirmLabel = stringResource(R.string.common_cancel),
                    keepLabel = stringResource(R.string.elearning_quiz_start_attempt),
                )

                QuizSheetPage.ConfirmSubmit -> SheetConfirmPage(
                    body = stringResource(R.string.elearning_quiz_confirm_submit_body),
                    onConfirm = { confirmSubmit = false },
                    onKeep = {
                        confirmSubmit = false
                        viewModel.onSubmit()
                    },
                    confirmLabel = stringResource(R.string.common_cancel),
                    keepLabel = stringResource(R.string.elearning_quiz_submit_attempt),
                )

                QuizSheetPage.ConfirmClose -> SheetConfirmPage(
                    body = if (lastInProgress?.answers?.any { !it.hasArrived } == true) {
                        stringResource(R.string.elearning_quiz_confirm_close_unsaved)
                    } else {
                        closeBody(quiz, end?.let { Duration.between(now, it) })
                    },
                    onConfirm = {
                        confirmClose = false
                        viewModel.onSaveDraft()
                        viewModel.closeAttempt()
                    },
                    onKeep = { confirmClose = false },
                    confirmLabel = stringResource(R.string.common_exit),
                    keepLabel = stringResource(R.string.common_continue),
                )
            }
        }
    }
}

/**
 * The in-sheet pages of the quiz modal. [depth] drives the header's directional morph; the
 * confirm pages sit one level deeper than the attempt they interrupt.
 */
private enum class QuizSheetPage(val depth: Int, val key: String) {
    Overview(0, "overview"),
    History(1, "history"),
    AttemptLoading(1, "attempt_loading"),
    Attempt(1, "attempt"),
    Submitting(1, "submitting"),
    Overdue(1, "overdue"),
    ConfirmStart(1, "confirm_start"),
    Review(1, "review"),
    ConfirmSubmit(2, "confirm_submit"),
    ConfirmClose(2, "confirm_close"),
}

/**
 * The overview level of the quiz sheet: icon fact rows (best grade, attempts used, time limit,
 * availability, instructions) above the start/resume action row. Startability accounts for the
 * open/close window, the attempt budget, and any resumable in-progress attempt.
 */
@Composable
private fun QuizOverviewPage(
    quiz: Quiz,
    attempts: List<QuizAttempt>,
    bestGrade: BestGrade?,
    now: Instant,
    onStartAttempt: () -> Unit,
    onResumeAttempt: (Int) -> Unit,
    onSubmitOverdue: (Int) -> Unit,
    onShowHistory: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val open = attempts.firstOrNull { it.isOpen }
    val closed = quiz.timeClose != null && !now.isBefore(quiz.timeClose)
    val notYetOpen = quiz.timeOpen != null && now.isBefore(quiz.timeOpen)
    val attemptsLeft = quiz.maxAttempts.let { max -> max == null || max <= 0 || attempts.size < max }
    val canStart = open != null || (!closed && !notYetOpen && attemptsLeft)

    Column(
        modifier = modifier
            .fillSheetPage()
            .padding(horizontal = 24.dp),
    ) {
        Column(
            modifier = Modifier
                .sheetBodyWeight(this)
                .fillMaxWidth()
                .verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            if (open?.state == AttemptState.Overdue) {
                IconRow(
                    icon = Icons.Outlined.Timer,
                    label = stringResource(R.string.elearning_quiz_overdue_title).uppercase(),
                    value = overdueBody(quiz, open, now),
                )
            }
            val bestGradeValue = bestGrade?.grade
            if (bestGradeValue != null) {
                IconRow(
                    icon = Icons.Outlined.EmojiEvents,
                    label = stringResource(R.string.elearning_quiz_best_grade_label),
                    value = buildString {
                        append(formatGradeValue(bestGradeValue))
                        bestGrade.maxGrade?.takeIf { it > 0 }?.let { append(" / ${formatGradeValue(it)}") }
                    },
                )
            }
            IconRow(
                icon = Icons.Outlined.Repeat,
                label = stringResource(R.string.elearning_quiz_attempts_label),
                value = attemptsValue(quiz, attempts.size),
            )
            quiz.timeLimitSeconds?.takeIf { it > 0 }?.let { limit ->
                IconRow(
                    icon = Icons.Outlined.Timer,
                    label = stringResource(R.string.elearning_quiz_time_label),
                    value = timeWords(Duration.ofSeconds(limit)),
                )
            }
            availabilityValue(quiz, now)?.let { (label, value) ->
                IconRow(icon = Icons.Outlined.Schedule, label = label, value = value)
            }
            quiz.intro?.takeIf { it.isNotBlank() }?.let { intro ->
                IconRow(
                    icon = Icons.AutoMirrored.Outlined.Notes,
                    label = stringResource(R.string.elearning_quiz_instructions_label),
                ) {
                    HtmlBody(html = intro, color = scheme.onSurface)
                }
            }
        }

        Spacer(Modifier.height(16.dp))

        QuizActionRow(
            canStart = canStart,
            primaryLabel = primaryActionLabel(open, notYetOpen, closed, attemptsLeft),
            primaryIcon = when (open?.state) {
                null -> Icons.AutoMirrored.Filled.ArrowForward
                AttemptState.Overdue -> Icons.AutoMirrored.Filled.Send
                else -> Icons.Filled.PlayArrow
            },
            hasHistory = attempts.isNotEmpty(),
            onPrimary = {
                when (open?.state) {
                    null -> onStartAttempt()
                    AttemptState.Overdue -> onSubmitOverdue(open.id.value)
                    else -> onResumeAttempt(open.id.value)
                }
            },
            onShowHistory = onShowHistory,
        )

        Spacer(Modifier.height(24.dp))
    }
}

/**
 * The full attempt list, newest first, as a segmented Material Expressive group. Tapping a
 * finished attempt opens its review; an in-progress one resumes it, and one whose
 * time is up leads to where it can be submitted.
 */
@Composable
private fun QuizHistoryPage(
    attempts: List<QuizAttempt>,
    onResumeAttempt: (Int) -> Unit,
    onReviewAttempt: (Int) -> Unit,
) {
    val ordered = remember(attempts) { attempts.sortedByDescending { it.attemptNumber } }
    LazyColumn(
        modifier = Modifier
            .fillSheetPage()
            .padding(horizontal = 16.dp)
            .sheetScrollClip()
            .testTag(QuizDetailTestTags.HISTORY_LIST),
        contentPadding = PaddingValues(bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        itemsIndexed(ordered, key = { _, attempt -> attempt.id.value }) { index, attempt ->
            AttemptRow(
                attempt = attempt,
                isFirst = index == 0,
                isLast = index == ordered.lastIndex,
                modifier = Modifier.testTag(QuizDetailTestTags.attempt(attempt.id.value)),
                onClick = {
                    if (attempt.isOpen) onResumeAttempt(attempt.id.value)
                    else onReviewAttempt(attempt.id.value)
                },
            )
        }
    }
}

/**
 * Segmented attempt row: 28dp corners cap the group's ends, 6dp where rows touch — same
 * language as the maps building list. Carries the attempt number in a circle, state and date
 * as subtitle, the grade trailing, and a play glyph when the attempt is resumable.
 */
@Composable
private fun AttemptRow(
    attempt: QuizAttempt,
    isFirst: Boolean,
    isLast: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val inProgress = attempt.state == AttemptState.InProgress
    val haptic = rememberHapticManager()
    Surface(
        modifier = modifier
            .fillMaxWidth()
            .clickable(enabled = LocalIsOnline.current, onClick = { haptic.tap(); onClick() }),
        shape = RoundedCornerShape(
            topStart = if (isFirst) 28.dp else 6.dp,
            topEnd = if (isFirst) 28.dp else 6.dp,
            bottomStart = if (isLast) 28.dp else 6.dp,
            bottomEnd = if (isLast) 28.dp else 6.dp,
        ),
        color = scheme.surfaceContainer,
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 14.dp),
            horizontalArrangement = Arrangement.spacedBy(14.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Surface(shape = CircleShape, color = scheme.primaryContainer) {
                Box(
                    modifier = Modifier.size(36.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        text = attempt.attemptNumber.toString(),
                        style = MaterialTheme.typography.labelLarge,
                        fontWeight = FontWeight.SemiBold,
                        color = scheme.onPrimaryContainer,
                    )
                }
            }
            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(2.dp),
            ) {
                Text(
                    text = stringResource(R.string.elearning_quiz_attempt_number, attempt.attemptNumber),
                    style = MaterialTheme.typography.titleMediumEmphasized,
                    color = scheme.onSurface,
                )
                Text(
                    text = attemptSubtitle(attempt),
                    style = MaterialTheme.typography.bodySmall,
                    color = scheme.onSurfaceVariant,
                )
            }
            attempt.sumGrades?.let { grade ->
                Text(
                    text = formatGradeValue(grade),
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold,
                    color = scheme.onSurface,
                )
            }
            Icon(
                imageVector = if (inProgress) Icons.Filled.PlayArrow else Icons.Rounded.ChevronRight,
                contentDescription = null,
                tint = scheme.onSurfaceVariant,
                modifier = Modifier.size(if (inProgress) 20.dp else 24.dp),
            )
        }
    }
}

@Composable
private fun IconRow(
    icon: ImageVector,
    label: String,
    value: String? = null,
    valueContent: (@Composable () -> Unit)? = null,
) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Surface(
            shape = RoundedCornerShape(14.dp),
            color = scheme.surfaceContainerHigh,
            modifier = Modifier.size(44.dp),
        ) {
            Box(contentAlignment = Alignment.Center) {
                Icon(
                    imageVector = icon,
                    contentDescription = null,
                    tint = scheme.onSurfaceVariant,
                    modifier = Modifier.size(22.dp),
                )
            }
        }
        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(
                text = label,
                style = MaterialTheme.typography.labelSmall,
                color = scheme.onSurfaceVariant,
                fontWeight = FontWeight.SemiBold,
            )
            if (valueContent != null) {
                valueContent()
            } else {
                Text(
                    text = value.orEmpty(),
                    style = MaterialTheme.typography.bodyLarge,
                    color = scheme.onSurface,
                )
            }
        }
    }
}

/** Narrower than a lone button's, so that an icon and a two-word label fit the smaller half. */
private val PairContentPadding = PaddingValues(horizontal = 12.dp)

/** What a button of the pair needs beside its label: padding, icon, the space after it, and one for rounding. */
private val AroundPairLabel = 24.dp + 20.dp + 8.dp + 1.dp

/**
 * Connected button group: a wide brand leading button (start / resume) and a neutral tonal
 * "Storico" trailing half when there are attempts to look back at. With letters too large for the
 * two labels side by side, the buttons stand one above the other. Collapses to a single full-width
 * button when there's no history yet.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun QuizActionRow(
    canStart: Boolean,
    primaryLabel: String,
    primaryIcon: ImageVector,
    hasHistory: Boolean,
    onPrimary: () -> Unit,
    onShowHistory: () -> Unit,
) {
    val isOnline = LocalIsOnline.current
    val haptic = rememberHapticManager()

    if (!hasHistory) {
        BrandButton(
            label = primaryLabel,
            icon = primaryIcon,
            shape = RoundedCornerShape(28.dp),
            onClick = onPrimary,
            enabled = canStart && isOnline,
            modifier = Modifier.fillMaxWidth(),
        )
        return
    }

    val historyLabel = stringResource(R.string.elearning_quiz_history)
    val primary: @Composable (Shape, Modifier) -> Unit = { shape, modifier ->
        BrandButton(
            label = primaryLabel,
            icon = primaryIcon,
            shape = shape,
            onClick = onPrimary,
            enabled = canStart && isOnline,
            contentPadding = PairContentPadding,
            modifier = modifier,
        )
    }
    val history: @Composable (Shape, Modifier) -> Unit = { shape, modifier ->
        val scheme = MaterialTheme.colorScheme
        FilledTonalButton(
            onClick = { haptic.tap(); onShowHistory() },
            modifier = modifier
                .heightIn(min = 56.dp)
                .testTag(QuizDetailTestTags.HISTORY_ACTION),
            shape = shape,
            colors = ButtonDefaults.filledTonalButtonColors(
                containerColor = scheme.surfaceContainerHigh,
                contentColor = scheme.onSurface,
            ),
            contentPadding = PairContentPadding,
        ) {
            ActionLabel(historyLabel, Icons.Outlined.History)
        }
    }

    BoxWithConstraints(Modifier.fillMaxWidth()) {
        val measurer = rememberTextMeasurer()
        val style = MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.SemiBold)
        val density = LocalDensity.current
        fun needed(label: String) =
            with(density) { measurer.measure(label, style).size.width.toDp() } + AroundPairLabel

        val both = maxWidth - 4.dp
        val historyNeeds = needed(historyLabel)
        val leftForHistory = both - needed(primaryLabel)
        if (historyNeeds <= leftForHistory) {
            val historyWidth = (both / (PRIMARY_WEIGHT + 1f)).coerceIn(historyNeeds, leftForHistory)
            Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                primary(ButtonGroupDefaults.connectedLeadingButtonShape, Modifier.weight(1f))
                history(ButtonGroupDefaults.connectedTrailingButtonShape, Modifier.width(historyWidth))
            }
        } else {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                primary(RoundedCornerShape(28.dp), Modifier.fillMaxWidth())
                history(RoundedCornerShape(28.dp), Modifier.fillMaxWidth())
            }
        }
    }
}

/** How much wider the start button is than "Storico" beside it, as long as both labels have room. */
private const val PRIMARY_WEIGHT = 1.4f

@Composable
private fun BrandButton(
    label: String,
    icon: ImageVector,
    shape: Shape,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    contentPadding: PaddingValues = ButtonDefaults.ContentPadding,
) {
    val scheme = MaterialTheme.colorScheme
    val dark = LocalDarkTheme.current
    val haptic = rememberHapticManager()
    Button(
        onClick = { haptic.tap(); onClick() },
        enabled = enabled,
        modifier = modifier
            .heightIn(min = 56.dp)
            .testTag(QuizDetailTestTags.PRIMARY_ACTION),
        shape = shape,
        colors = ButtonDefaults.buttonColors(
            containerColor = if (dark) scheme.primaryContainer else scheme.primary,
            contentColor = if (dark) scheme.onPrimaryContainer else scheme.onPrimary,
        ),
        contentPadding = contentPadding,
    ) {
        ActionLabel(label, icon)
    }
}

@Composable
private fun RowScope.ActionLabel(text: String, icon: ImageVector) {
    Icon(icon, contentDescription = null, modifier = Modifier.size(20.dp))
    Spacer(Modifier.width(8.dp))
    Text(text, modifier = Modifier.weight(1f, fill = false), fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center)
}

@Composable
private fun attemptsCountLabel(count: Int): String =
    pluralStringResource(R.plurals.elearning_quiz_attempts_count, count, count)

@Composable
private fun attemptSubtitle(attempt: QuizAttempt): String {
    val state = when (attempt.state) {
        AttemptState.InProgress -> stringResource(R.string.elearning_quiz_state_in_progress)
        AttemptState.Overdue -> stringResource(R.string.elearning_quiz_state_overdue)
        AttemptState.Finished -> stringResource(R.string.elearning_quiz_state_finished)
        AttemptState.Abandoned -> stringResource(R.string.elearning_quiz_state_abandoned)
        AttemptState.Unknown -> stringResource(R.string.elearning_quiz_state_unknown)
    }
    val instant = attempt.timeFinish ?: attempt.timeStart
    return if (instant != null) "$state · ${DateFmt.format(instant)}" else state
}

/** What starting means: the attempt counts, and its time, which ends with the quiz where that closes sooner. */
@Composable
private fun startBody(quiz: Quiz, number: Int, now: Instant): String {
    val time = quiz.timeToAnswer(now)
    return listOfNotNull(
        quiz.maxAttempts?.takeIf { it > 0 }?.let { stringResource(R.string.elearning_quiz_confirm_start_limited, number, it) },
        when {
            time == null -> stringResource(R.string.elearning_quiz_confirm_start_body)
            quiz.submitsByItself -> stringResource(R.string.elearning_quiz_confirm_start_timed, timeWords(time))
            quiz.overdueHandling == null -> stringResource(R.string.elearning_quiz_confirm_start_timed_unknown, timeWords(time))
            else -> stringResource(R.string.elearning_quiz_confirm_start_timed_unsubmitted, timeWords(time))
        },
    ).joinToString(" ")
}

/** What leaving means with [left] until the attempt's end; null without one. */
@Composable
private fun closeBody(quiz: Quiz?, left: Duration?): String = when {
    left == null || !quiz.countsDown(left) -> stringResource(R.string.elearning_quiz_confirm_close_body)
    quiz?.submitsByItself == true -> stringResource(R.string.elearning_quiz_confirm_close_timed, timeWords(left, withHours = true))
    quiz?.overdueHandling == null -> stringResource(R.string.elearning_quiz_confirm_close_timed_unknown, timeWords(left, withHours = true))
    else -> stringResource(R.string.elearning_quiz_confirm_close_timed_unsubmitted, timeWords(left, withHours = true))
}

/** Past the last moment E-Learning still takes the submission for a minute: then no time is named. */
@Composable
private fun overdueBody(quiz: Quiz?, attempt: QuizAttempt?, now: Instant): String {
    val until = attempt?.let { quiz?.submitBy(it) }?.takeIf { it.isAfter(now) }
        ?: return stringResource(R.string.elearning_quiz_overdue_body)
    return stringResource(R.string.elearning_quiz_overdue_body_until, DateFmt.format(until))
}

@Composable
private fun primaryActionLabel(
    open: QuizAttempt?,
    notYetOpen: Boolean,
    closed: Boolean,
    attemptsLeft: Boolean,
): String = when {
    open?.state == AttemptState.Overdue -> stringResource(R.string.elearning_quiz_submit_attempt)
    open != null -> stringResource(R.string.elearning_quiz_resume)
    notYetOpen -> stringResource(R.string.elearning_quiz_not_open_yet)
    closed -> stringResource(R.string.elearning_quiz_closed)
    !attemptsLeft -> stringResource(R.string.elearning_quiz_attempts_exhausted)
    else -> stringResource(R.string.elearning_quiz_start_attempt)
}

@Composable
private fun attemptsValue(quiz: Quiz, used: Int): String {
    val max = quiz.maxAttempts
    return when {
        max != null && max > 0 -> stringResource(R.string.elearning_quiz_attempts_used, used, max)
        used == 0 -> stringResource(R.string.elearning_quiz_attempts_unlimited)
        else -> stringResource(R.string.elearning_quiz_attempts_used_unlimited, used)
    }
}

/** (label, value) for the availability fact row, or null when the quiz is always open. */
@Composable
private fun availabilityValue(quiz: Quiz, now: Instant): Pair<String, String>? {
    quiz.timeOpen?.takeIf { it.isAfter(now) }?.let {
        return stringResource(R.string.elearning_quiz_opening_label) to
            stringResource(R.string.elearning_quiz_opens, DateFmt.format(it))
    }
    quiz.timeClose?.let {
        return if (it.isAfter(now)) {
            stringResource(R.string.elearning_quiz_closing_label) to
                stringResource(R.string.elearning_quiz_closes, DateFmt.format(it))
        } else {
            stringResource(R.string.elearning_quiz_closing_label) to
                stringResource(R.string.elearning_quiz_closed_on, DateFmt.format(it))
        }
    }
    return null
}

private val DateFmt: DateTimeFormatter = DateTimeFormatter
    .ofPattern("EEE d MMM, HH:mm", Locale.getDefault())
    .withZone(ZoneId.systemDefault())
