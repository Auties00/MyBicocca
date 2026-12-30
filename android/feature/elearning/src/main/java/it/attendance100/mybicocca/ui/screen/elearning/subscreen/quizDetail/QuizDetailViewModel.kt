package it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail

import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.core.state.SyncStatus
import it.attendance100.mybicocca.core.state.valueOrNull
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.elearning.course.CourseId
import it.attendance100.mybicocca.domain.model.elearning.quiz.AttemptAnswer
import it.attendance100.mybicocca.domain.model.elearning.quiz.AttemptId
import it.attendance100.mybicocca.domain.model.elearning.quiz.AttemptPage
import it.attendance100.mybicocca.domain.model.elearning.quiz.AttemptQuestion
import it.attendance100.mybicocca.domain.model.elearning.quiz.AttemptState
import it.attendance100.mybicocca.domain.model.elearning.quiz.LeftOut
import it.attendance100.mybicocca.domain.model.elearning.quiz.BestGrade
import it.attendance100.mybicocca.domain.model.elearning.quiz.Quiz
import it.attendance100.mybicocca.domain.model.elearning.quiz.QuizAttempt
import it.attendance100.mybicocca.domain.model.elearning.quiz.QuizAttemptClosedException
import it.attendance100.mybicocca.domain.model.elearning.quiz.QuizAttemptOutOfStepException
import it.attendance100.mybicocca.domain.model.elearning.quiz.QuizAttemptOverdueException
import it.attendance100.mybicocca.domain.model.elearning.quiz.QuizId
import it.attendance100.mybicocca.domain.model.elearning.quiz.endOf
import it.attendance100.mybicocca.domain.model.elearning.quiz.isOpen
import it.attendance100.mybicocca.domain.model.elearning.quiz.submitsByItself
import it.attendance100.mybicocca.domain.usecase.account.ObserveActiveAccountUseCase
import it.attendance100.mybicocca.domain.usecase.elearning.quiz.DropKeptAnswersUseCase
import it.attendance100.mybicocca.domain.usecase.elearning.quiz.ElearningTimeUseCase
import it.attendance100.mybicocca.domain.usecase.elearning.quiz.KeepQuizDraftUseCase
import it.attendance100.mybicocca.domain.usecase.elearning.quiz.LeaveOutAnswersUseCase
import it.attendance100.mybicocca.domain.usecase.elearning.quiz.LoadAttemptPageUseCase
import it.attendance100.mybicocca.domain.usecase.elearning.quiz.LoadAttemptQuestionsUseCase
import it.attendance100.mybicocca.domain.usecase.elearning.quiz.LoadAttemptReviewUseCase
import it.attendance100.mybicocca.domain.usecase.elearning.quiz.ObserveDraftAnswersUseCase
import it.attendance100.mybicocca.domain.usecase.elearning.quiz.ObserveQuizAttemptsUseCase
import it.attendance100.mybicocca.domain.usecase.elearning.quiz.ObserveQuizBestGradeUseCase
import it.attendance100.mybicocca.domain.usecase.elearning.quiz.ObserveQuizUseCase
import it.attendance100.mybicocca.domain.usecase.elearning.quiz.RefreshCourseQuizzesUseCase
import it.attendance100.mybicocca.domain.usecase.elearning.quiz.RefreshQuizAttemptsUseCase
import it.attendance100.mybicocca.domain.usecase.elearning.quiz.SaveQuizDraftUseCase
import it.attendance100.mybicocca.domain.usecase.elearning.quiz.StartQuizAttemptUseCase
import it.attendance100.mybicocca.domain.usecase.elearning.quiz.SubmitQuizAttemptUseCase
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail.ext.LeftOutAnswer
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail.ext.UnsentAnswers
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail.ext.afterOwnSave
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail.ext.comparedWith
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail.ext.differsInBlanks
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail.ext.hasArrived
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail.ext.isIn
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail.ext.onElearning
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail.ext.refused
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail.ext.sent
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail.ext.textOf
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail.state.AttemptUiState
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail.state.QuizDetailOneShotEvent
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.Job
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import dagger.assisted.Assisted
import dagger.assisted.AssistedFactory
import dagger.assisted.AssistedInject
import it.attendance100.mybicocca.ui.navigation.route.SheetRoute
import java.io.IOException
import java.time.Duration
import java.time.Instant

/**
 * Drives the quiz detail sheet: the overview facts, the attempt history, and the full attempt
 * lifecycle from start to review.
 *
 * Streams by role — data: [quiz], [attempts], and [bestGrade] observe the Room cache for the
 * active account, while [attemptUi] is the live attempt state machine the sheet renders (idle,
 * loading, in progress, submitting, reviewing); sync: [syncStatus] tracks the attempts refresh
 * run on account activation and on [pullToRefresh]; one-shot: [oneShotEvents] carries attempt
 * lifecycle markers and failures.
 *
 * Actions: [onStartAttempt] starts a server-side attempt and lands on its first page;
 * [resumeAttempt] reopens an in-progress one, and [submitOverdue] submits one whose time is up;
 * [loadPage] moves between server pages, with answers and flags accumulating across pages; [setAnswer] and [toggleFlag] mutate the live
 * state; [onSaveDraft] persists answers without finishing, again and again until E-Learning has
 * them; [onTimeUp] submits at the end of the time, if E-Learning agrees that it is over; [onSubmit] finishes the attempt,
 * refreshes the history, and flows straight into the review; [viewReview] opens a finished
 * attempt's review; [closeAttempt] returns to idle.
 */
@OptIn(ExperimentalCoroutinesApi::class)
@HiltViewModel(assistedFactory = QuizDetailViewModel.Factory::class)
class QuizDetailViewModel @AssistedInject constructor(
    @Assisted private val key: SheetRoute.QuizDetail,
    private val savedState: SavedStateHandle,
    observeActiveAccount: ObserveActiveAccountUseCase,
    private val observeQuiz: ObserveQuizUseCase,
    private val observeAttempts: ObserveQuizAttemptsUseCase,
    private val observeBestGrade: ObserveQuizBestGradeUseCase,
    private val refreshAttempts: RefreshQuizAttemptsUseCase,
    private val refreshQuizzes: RefreshCourseQuizzesUseCase,
    private val startAttempt: StartQuizAttemptUseCase,
    private val loadAttemptPage: LoadAttemptPageUseCase,
    private val saveDraft: SaveQuizDraftUseCase,
    private val keepDraft: KeepQuizDraftUseCase,
    private val observeDraftAnswers: ObserveDraftAnswersUseCase,
    private val loadAttemptQuestions: LoadAttemptQuestionsUseCase,
    private val elearningTime: ElearningTimeUseCase,
    private val submitAttempt: SubmitQuizAttemptUseCase,
    private val loadReview: LoadAttemptReviewUseCase,
    private val dropKept: DropKeptAnswersUseCase,
    private val leaveOut: LeaveOutAnswersUseCase,
    private val turns: AttemptTurns,
) : ViewModel() {

    @AssistedFactory
    interface Factory {
        fun create(key: SheetRoute.QuizDetail): QuizDetailViewModel
    }

    private val quizId: QuizId = QuizId(key.quizId)

    private val activeAccountId: Flow<AccountId?> = observeActiveAccount()
        .map { it?.id }
        .distinctUntilChanged()

    val quiz: StateFlow<Loadable<Quiz>> = activeAccountId
        .flatMapLatest { id ->
            if (id == null) flowOf(Loadable.NotYetLoaded) else observeQuiz(id, quizId)
        }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(STATE_KEEP_ALIVE_MS), Loadable.NotYetLoaded)

    val attempts: StateFlow<Loadable<List<QuizAttempt>>> = activeAccountId
        .flatMapLatest { id ->
            if (id == null) flowOf(Loadable.Loaded(emptyList())) else observeAttempts(id, quizId)
        }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(STATE_KEEP_ALIVE_MS), Loadable.NotYetLoaded)

    val bestGrade: StateFlow<Loadable<BestGrade?>> = activeAccountId
        .flatMapLatest { id ->
            if (id == null) flowOf(Loadable.Loaded<BestGrade?>(null)) else observeBestGrade(id, quizId)
        }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(STATE_KEEP_ALIVE_MS), Loadable.NotYetLoaded)

    private val _attemptUi = MutableStateFlow<AttemptUiState>(AttemptUiState.Idle)
    val attemptUi: StateFlow<AttemptUiState> = _attemptUi.asStateFlow()

    private val _syncStatus = MutableStateFlow<SyncStatus>(SyncStatus.Idle)
    val syncStatus: StateFlow<SyncStatus> = _syncStatus.asStateFlow()

    private val keeping = Mutex()

    /** When E-Learning last answered about an attempt, by its own clock. */
    private val heardAt = mutableMapOf<AttemptId, Instant>()

    /** Attempts the student has left while their answers were still on the way. */
    private val left = mutableMapOf<AttemptId, AttemptUiState.InProgress>()

    /** Attempts whose last step went out once their time was up, without word of what became of it. */
    private val unclear = mutableSetOf<AttemptId>()
    private var retries: Pair<AttemptId, Job>? = null
    private var autosave: Pair<AttemptId, Job>? = null
    private val onScreen = MutableStateFlow(false)

    private val oneShotChannel = Channel<QuizDetailOneShotEvent>(Channel.BUFFERED)
    val oneShotEvents: Flow<QuizDetailOneShotEvent> = oneShotChannel.receiveAsFlow()

    init {
        turns.opened(attemptUi)
        viewModelScope.launch {
            activeAccountId.filterNotNull().distinctUntilChanged().collect { id ->
                runRefresh(id)
            }
        }
    }

    override fun onCleared() = turns.closed(attemptUi)

    private suspend fun runRefresh(accountId: AccountId) {
        _syncStatus.value = SyncStatus.Refreshing
        runCatching { refreshAttempts(accountId, quizId) }
            .onSuccess {
                // E-Learning says what becomes of a late attempt only while the quiz is open to the student.
                val isUnknown = observeQuiz(accountId, quizId).first().valueOrNull()?.overdueHandling == null
                runCatching { refreshQuizzes(accountId, CourseId(key.courseId), force = isUnknown) }
                _syncStatus.value = SyncStatus.Idle
            }
            .onFailure {
                _syncStatus.value = SyncStatus.Failed(it)
                oneShotChannel.trySend(QuizDetailOneShotEvent.RefreshFailed(it))
            }
    }

    fun pullToRefresh() {
        viewModelScope.launch { runRefresh(activeAccountId.filterNotNull().first()) }
    }

    fun onStartAttempt() {
        // Tapped twice, the second answer would take the place of the attempt that is open by then.
        if (_attemptUi.value != AttemptUiState.Idle) return
        _attemptUi.value = AttemptUiState.Loading
        viewModelScope.launch {
            val accountId = activeAccountId.filterNotNull().first()
            // Asked to start one, E-Learning gives up an open attempt whose time is up. The list, which
            // changes nothing there, tells of one that this device doesn't know of.
            try {
                refreshAttempts(accountId, quizId)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _attemptUi.value = AttemptUiState.Idle
                oneShotChannel.trySend(QuizDetailOneShotEvent.RefreshFailed(e))
                return@launch
            }
            val open = observeAttempts(accountId, quizId).first().valueOrNull()?.firstOrNull { it.isOpen && !it.previewMode }
            if (open != null) {
                _attemptUi.value = AttemptUiState.Resuming
                return@launch reopen(accountId, open.id)
            }
            runCatching { startAttempt(accountId, quizId) }
                .onSuccess { id ->
                    oneShotChannel.trySend(QuizDetailOneShotEvent.AttemptStarted(id))
                    _attemptUi.value = AttemptUiState.Resuming
                    // Also an attempt that was already open, with answers kept from it.
                    reopen(accountId, id, isRunning = true)
                }
                .onFailure {
                    _attemptUi.value = AttemptUiState.Idle
                    oneShotChannel.trySend(QuizDetailOneShotEvent.RefreshFailed(it))
                    // There may be an open one that this device doesn't know of: the quiz then offers that.
                    runCatching { refreshAttempts(accountId, quizId) }
                }
        }
    }

    /**
     * Reopens an attempt with the answers that never reached E-Learning and sends them, unless it
     * has other ones by now. Without its word on that, the attempt doesn't open.
     *
     * Past the end, asking for the attempt would close it without those answers, or have E-Learning give
     * it up: then they go first, and with none a save without answers. That one isn't just a question.
     * By its own clock E-Learning leaves the attempt open while there is time left; past the end it marks
     * it as waiting for its submission where the quiz has a grace period, and submits it with the answers
     * it has where not, also when this device doesn't know which. Another goes out only where the first
     * found time left and the end has passed since. When its answer gets lost, the list, which changes
     * nothing, tells what became of the attempt.
     *
     * One that E-Learning keeps open only to be submitted waits for the student to do that.
     */
    fun resumeAttempt(id: AttemptId) {
        if (_attemptUi.value == AttemptUiState.Loading) return
        if (_attemptUi.value == AttemptUiState.Idle) _attemptUi.value = AttemptUiState.Resuming
        viewModelScope.launch { reopen(activeAccountId.filterNotNull().first(), id) }
    }

    /** @param isRunning E-Learning has just said that there is time left. */
    private suspend fun reopen(accountId: AccountId, id: AttemptId, isRunning: Boolean = false) {
        // What was sent on leaving arrives first: it would pass for somebody else's answer.
        // Asked for twice on a slow line, it is open by then, perhaps with something typed.
        turns.ofPage(id) { if (attempt(id) == null) reopenInTurn(accountId, id, isRunning = isRunning) }
        if (attempt(id)?.answers?.isNotEmpty() == true) save(accountId, id)
    }

    /** @param overdue E-Learning said that the attempt only waits to be submitted; the list here may be older. */
    private suspend fun reopenInTurn(
        accountId: AccountId,
        id: AttemptId,
        overdue: Boolean = false,
        isRunning: Boolean = false,
    ) {
        var isUnderWay = false
        try {
            left -= id
            val kept = observeDraftAnswers(accountId, id).first()
            val wasUnclear = id in unclear
            // The list may be older than the end. Answers for the last moments don't wait for it.
            if (!overdue && (wasUnclear || mayHaveEnded(accountId, id) && (kept.isEmpty() || canAsk(accountId, id)))) {
                runCatching { refreshAttempts(accountId, quizId) }.onSuccess {
                    val listed = listedState(accountId, id)
                    if (listed == AttemptState.Finished || listed == AttemptState.Abandoned) {
                        unclear -= id
                        return if (wasUnclear) showResult(accountId, id, timeUp = true, ended = listed)
                        else endClosed(accountId, id, QuizAttemptClosedException(IllegalStateException("listed as ${listed.raw}")))
                    }
                }.onFailure {
                    val hasEnded = wasUnclear || endOf(accountId, id)?.isBefore(elearningNow()) == true
                    val isOverdue = listedState(accountId, id) == AttemptState.Overdue
                    if (kept.isEmpty() && hasEnded && !canAsk(accountId, id) && !isOverdue) throw it
                }
            }
            val ended = overdue || listedState(accountId, id) == AttemptState.Overdue
            suspend fun send(answers: List<AttemptAnswer>): AttemptState {
                // Before the end it is an ordinary save, which hands nothing in.
                isUnderWay = endOf(accountId, id)?.let { elearningNow().isBefore(it.minusSeconds(ASK_BEFORE_END_S)) } != true
                val state = try {
                    saveDraft(accountId, id, answers)
                } catch (e: QuizAttemptOutOfStepException) {
                    // Refused, which changed nothing.
                    isUnderWay = false
                    throw e
                }
                isUnderWay = false
                unclear -= id
                return state
            }

            /** The step with [answers]; without any only where the time decides, and null where the questions can come. */
            suspend fun step(answers: List<AttemptAnswer>): AttemptState? = when {
                answers.isNotEmpty() -> send(answers)
                ended -> AttemptState.Overdue
                isRunning || !mayHaveEnded(accountId, id) || canAsk(accountId, id) -> null
                else -> {
                    untilOver(accountId, id)?.let { delay(it.toMillis()) }
                    send(emptyList())
                }
            }
            var sent = emptyList<AttemptAnswer>()
            var state = if (kept.isNotEmpty() && (ended || mayHaveEnded(accountId, id))) {
                val questions = when (askNow(accountId, id)) {
                    Ask.Freely -> loadAttemptQuestions(accountId, id)
                    Ask.Quickly -> quickLook(accountId, id)
                    Ask.No -> null
                }
                sent = questions?.let { kept.newer(accountId, id, it) } ?: kept.notLeftOut()
                try {
                    sent.sendInStep(canAsk = questions != null) { step(it) }
                } catch (_: QuizAttemptOutOfStepException) {
                    sent = if (askNow(accountId, id) != Ask.No) kept.newer(accountId, id) else {
                        // E-Learning has something newer, and it is too late to ask what.
                        leaveOut(accountId, id, sent.map { it.slot })
                        emptyList()
                    }
                    step(sent)
                }
            } else if (kept.isEmpty()) step(emptyList()) else null
            // Little time is left by its word: the questions would arrive just after the end.
            if (state == AttemptState.InProgress) untilOver(accountId, id)?.let {
                delay(it.toMillis())
                state = send(emptyList())
            }
            when (state) {
                AttemptState.Overdue -> {
                    // They may have come too late, and then go along with the submission.
                    if (sent.isNotEmpty() && isLate(endOf(accountId, id))) {
                        val here = observeDraftAnswers(accountId, id).first()
                        keepDraft(accountId, id, here + sent.filter { old -> here.none { it.slot == old.slot } })
                    }
                    waitForSubmission(id)
                }
                AttemptState.Finished, AttemptState.Abandoned -> {
                    if (state == AttemptState.Finished) dropArrived(accountId, id, kept.map { it.slot })
                    showResult(accountId, id, timeUp = true, ended = state)
                }
                // Those left out show up beside E-Learning's.
                else -> open(accountId, id, observeDraftAnswers(accountId, id).first())
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: QuizAttemptClosedException) {
            endClosed(accountId, id, e)
        } catch (e: Exception) {
            // The answers kept here go along when the student submits it.
            if (overdue) waitForSubmission(id) else if (isUnderWay) readBack(accountId, id, e) else when (stateAfter(accountId, id, e)) {
                AttemptState.Overdue -> reopenInTurn(accountId, id, overdue = true)
                AttemptState.Finished, AttemptState.Abandoned -> endClosed(accountId, id, QuizAttemptClosedException(e))
                else -> backToQuiz(e)
            }
        }
    }

    /** What became of an attempt whose last step got no answer: the list says it and changes nothing. */
    private suspend fun readBack(accountId: AccountId, id: AttemptId, cause: Exception) =
        when (val state = stateByList(accountId, id)) {
            AttemptState.Overdue -> waitForSubmission(id)
            AttemptState.Finished, AttemptState.Abandoned -> showResult(accountId, id, timeUp = true, ended = state)
            // Not there yet, or never to arrive.
            else -> {
                unclear += id
                _attemptUi.value = AttemptUiState.Idle
                oneShotChannel.trySend(QuizDetailOneShotEvent.Unclear(cause))
            }
        }

    /** The attempt's state in E-Learning's list, asked for now; null when it doesn't come. */
    private suspend fun stateByList(accountId: AccountId, id: AttemptId): AttemptState? = try {
        refreshAttempts(accountId, quizId)
        listedState(accountId, id)
    } catch (e: CancellationException) {
        throw e
    } catch (_: Exception) {
        null
    }

    /**
     * How long to wait where the attempt's questions would arrive just after its end, and have
     * E-Learning give it up; null where they can be asked for.
     */
    private suspend fun untilOver(accountId: AccountId, id: AttemptId): Duration? {
        if (isSubmittedByElearning(accountId) || askNow(accountId, id) != Ask.No) return null
        val over = endOf(accountId, id)?.plusSeconds(CLOCK_OFF_S) ?: return null
        return Duration.between(elearningNow(), over).takeIf { it > Duration.ZERO }
    }

    /** Whether E-Learning submits the attempt by itself at the end, so that a late question loses nothing. */
    private suspend fun isSubmittedByElearning(accountId: AccountId) =
        observeQuiz(accountId, quizId).first().valueOrNull()?.submitsByItself == true

    /** The answers E-Learning has nothing newer for; of the others this device keeps those left out. */
    private suspend fun List<AttemptAnswer>.newer(
        accountId: AccountId,
        id: AttemptId,
        questions: List<AttemptQuestion>? = null,
    ): List<AttemptAnswer> {
        val compared = comparedWith(questions ?: loadAttemptQuestions(accountId, id))
        dropKept(accountId, id, compared.arrived)
        if (compared.leftOut.isNotEmpty()) leaveOut(accountId, id, compared.leftOut.map { it.slot })
        return compared.toSend
    }

    /**
     * Sends these answers. When E-Learning finds them out of step and can't be asked any more, an
     * earlier save of this device may have arrived without an answer: then they fit after that one.
     */
    private suspend fun <T> List<AttemptAnswer>.sendInStep(canAsk: Boolean, send: suspend (List<AttemptAnswer>) -> T): T {
        var answers = this
        while (true) {
            try {
                return send(answers)
            } catch (e: QuizAttemptOutOfStepException) {
                answers = (if (canAsk) null else answers.afterOwnSave()) ?: throw e
            }
        }
    }

    /** Those to send without another look: E-Learning had something newer for the others already. */
    private fun List<AttemptAnswer>.notLeftOut() = filter { it.leftOut == LeftOut.No }

    /** Forgets the answers of [slots] that went with a submission, unless they may have come too late. */
    private suspend fun dropArrived(accountId: AccountId, id: AttemptId, slots: List<Int>) {
        if (slots.isEmpty() || isLate(endOf(accountId, id))) return
        dropKept(accountId, id, observeDraftAnswers(accountId, id).first().filter { it.slot in slots && it.leftOut == LeftOut.No })
    }

    /**
     * What has become of an attempt that E-Learning refuses to show. Past the closing time of the
     * quiz it gives the same answer whatever the attempt's state is, but its list still tells.
     */
    private suspend fun stateAfter(accountId: AccountId, id: AttemptId, refusal: Exception): AttemptState? = when (refusal) {
        is QuizAttemptOverdueException -> AttemptState.Overdue
        // Nobody answered, so nothing is known.
        is IOException -> null
        else -> runCatching { refreshAttempts(accountId, quizId) }.fold({ listedState(accountId, id) }, { null })
    }

    /** E-Learning only waits for the attempt to be submitted, which nothing but the student's word does. */
    private fun waitForSubmission(id: AttemptId) {
        _attemptUi.value = AttemptUiState.Overdue(id)
    }

    /** The attempt can't be opened. */
    private fun backToQuiz(cause: Exception) {
        _attemptUi.value = AttemptUiState.Idle
        oneShotChannel.trySend(QuizDetailOneShotEvent.RefreshFailed(cause))
    }

    /** The student submits an attempt whose time is up, with the answers that are still on this device. */
    fun submitOverdue(id: AttemptId) {
        if (_attemptUi.value != AttemptUiState.Idle && _attemptUi.value !is AttemptUiState.Overdue) return
        _attemptUi.value = AttemptUiState.Submitting(id)
        viewModelScope.launch {
            val accountId = activeAccountId.filterNotNull().first()
            turns.ofPage(id) { submitOverdueInTurn(accountId, id) }
        }
    }

    private suspend fun submitOverdueInTurn(accountId: AccountId, id: AttemptId) = try {
        val kept = observeDraftAnswers(accountId, id).first()
        val ask = askNow(accountId, id)
        var unsent = try {
            // Once the grace period is over, asking about the attempt would end it unsubmitted, while
            // the submission itself is still taken for a moment.
            val questions = when {
                kept.isEmpty() || ask == Ask.No -> null
                ask == Ask.Quickly -> quickLook(accountId, id)
                else -> loadAttemptQuestions(accountId, id)
            }
            questions?.let(kept::comparedWith) ?: UnsentAnswers(kept.notLeftOut(), emptyList())
        } catch (e: CancellationException) {
            throw e
        } catch (e: QuizAttemptClosedException) {
            throw e
        } catch (_: Exception) {
            UnsentAnswers(kept.notLeftOut(), emptyList())
        }
        var late = unsent.toSend.isNotEmpty() && isLate(endOf(accountId, id))
        // E-Learning submits the attempt also when it is too late for the answers, and then doesn't
        // look at them. While it does, it wants to know where the attempt has got to.
        val ended = try {
            unsent.toSend.sendInStep(canAsk = ask == Ask.Freely) { submitAttempt(accountId, id, it, true) }
        } catch (e: QuizAttemptOutOfStepException) {
            try {
                // Asked now, E-Learning would give the attempt up: it goes without them.
                if (ask == Ask.No) throw e
                unsent = kept.comparedWith(loadAttemptQuestions(accountId, id))
                submitAttempt(accountId, id, unsent.toSend, true)
            } catch (_: QuizAttemptOutOfStepException) {
                late = true
                submitAttempt(accountId, id, emptyList(), true)
            }
        }
        dropKept(accountId, id, unsent.arrived)
        if (unsent.leftOut.isNotEmpty()) leaveOut(accountId, id, unsent.leftOut.map { it.slot })
        if (ended != AttemptState.Abandoned && !late) dropArrived(accountId, id, unsent.toSend.map { it.slot })
        showResult(accountId, id, timeUp = true, late = late, ended = ended)
    } catch (e: CancellationException) {
        throw e
    } catch (e: QuizAttemptClosedException) {
        endClosed(accountId, id, e)
    } catch (e: Exception) {
        when (val state = stateByList(accountId, id)) {
            AttemptState.Finished, AttemptState.Abandoned -> showResult(accountId, id, timeUp = true, ended = state)
            else -> {
                waitForSubmission(id)
                oneShotChannel.trySend(if (state == null) QuizDetailOneShotEvent.Unclear(e) else QuizDetailOneShotEvent.RefreshFailed(e))
            }
        }
    }

    private suspend fun open(accountId: AccountId, id: AttemptId, kept: List<AttemptAnswer>) {
        val unsent = if (kept.isEmpty()) UnsentAnswers(emptyList(), emptyList())
        else kept.comparedWith(loadAttemptQuestions(accountId, id))
        val page = loadAttemptPage(accountId, id, 0)
        heardFrom(id)
        _attemptUi.value = AttemptUiState.InProgress(id, page, unsent.toSend, flagged = emptySet(), leftOut = unsent.leftOut)
        if (kept.isNotEmpty()) keepUnsent(accountId, id)
    }

    /** Whether the attempt's time is up, nearly up or unknown, by E-Learning's clock. */
    private suspend fun mayHaveEnded(accountId: AccountId, id: AttemptId): Boolean {
        val quiz = observeQuiz(accountId, quizId).first().valueOrNull() ?: return true
        val attempt = observeAttempts(accountId, quizId).first().valueOrNull()?.firstOrNull { it.id == id } ?: return true
        if (attempt.state != AttemptState.InProgress) return true
        val end = quiz.endOf(attempt) ?: return false
        return elearningNow().isAfter(end.minusSeconds(END_MARGIN_S))
    }

    private suspend fun listedState(accountId: AccountId, id: AttemptId): AttemptState? =
        observeAttempts(accountId, quizId).first().valueOrNull()?.firstOrNull { it.id == id }?.state

    /** How E-Learning can be asked about an attempt without ending it: it does that past the end or a grace period. */
    private enum class Ask { Freely, Quickly, No }

    private suspend fun canAsk(accountId: AccountId, id: AttemptId): Boolean = askNow(accountId, id) == Ask.Freely

    /** No when the end isn't known. */
    private suspend fun askNow(accountId: AccountId, id: AttemptId): Ask {
        val quiz = observeQuiz(accountId, quizId).first().valueOrNull() ?: return Ask.No
        val attempt = observeAttempts(accountId, quizId).first().valueOrNull()?.firstOrNull { it.id == id } ?: return Ask.No
        return askNow(quiz.endOf(attempt), quiz.gracePeriodSeconds)
    }

    private fun askNow(end: Instant?, graceS: Long?): Ask {
        fun isBefore(endMarginS: Long, graceMarginS: Long) = end == null ||
            elearningNow().isBefore(end.minusSeconds(endMarginS)) ||
            (graceS != null && elearningNow().isBefore(end.plusSeconds(graceS - graceMarginS)))
        return when {
            isBefore(ASK_BEFORE_END_S, END_MARGIN_S) -> Ask.Freely
            isBefore(QUICK_BEFORE_END_S, QUICK_BEFORE_END_S) -> Ask.Quickly
            else -> Ask.No
        }
    }

    /** What E-Learning has, if it says so at once: the answers here can't wait for it. */
    private suspend fun quickLook(accountId: AccountId, id: AttemptId, withinMs: Long = QUICK_LOOK_MS): List<AttemptQuestion>? = try {
        withTimeoutOrNull(withinMs) { loadAttemptQuestions(accountId, id) }
    } catch (e: CancellationException) {
        throw e
    } catch (e: QuizAttemptClosedException) {
        throw e
    } catch (_: Exception) {
        null
    }

    private fun heardFrom(id: AttemptId) {
        heardAt[id] = elearningNow()
    }

    private suspend fun endOf(accountId: AccountId, id: AttemptId): Instant? {
        val attempt = observeAttempts(accountId, quizId).first().valueOrNull()?.firstOrNull { it.id == id } ?: return null
        return attempt.endsAt ?: observeQuiz(accountId, quizId).first().valueOrNull()?.endOf(attempt)
    }

    /** Whether answers sent just now may have come too late for an attempt that ended at [end]. */
    private fun isLate(end: Instant?) = end == null || elearningNow().isAfter(end.plusSeconds(LATE_S))

    /** E-Learning's time, which this device's clock can be wrong about. */
    fun elearningNow(): Instant = elearningTime()

    /**
     * Saves, then turns to another page. Until the answers have arrived, or while that page doesn't
     * come, the student stays on this one with everything they have answered.
     */
    fun loadPage(page: Int) {
        val current = _attemptUi.value as? AttemptUiState.InProgress ?: return
        if (current.turning) return
        val id = current.attemptId
        updateAttempt(id) { it.copy(turning = true) }
        viewModelScope.launch {
            val accountId = activeAccountId.filterNotNull().first()
            try {
                if (save(accountId, id)) attempt(id)?.let {
                    // Otherwise the time runs out on this page.
                    if (canReload(accountId, it)) showPage(accountId, loadAttemptPage(accountId, id, page))
                    else if (it.page.endsAt?.isAfter(elearningNow()) == false) onTimeUp()
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: QuizAttemptClosedException) {
                if (attempt(id) != null) endClosed(accountId, id, e)
            } catch (e: Exception) {
                val state = stateAfter(accountId, id, e)
                val current = attempt(id)
                when {
                    state != AttemptState.Overdue && state != AttemptState.Finished && state != AttemptState.Abandoned ->
                        oneShotChannel.trySend(QuizDetailOneShotEvent.RefreshFailed(e))
                    // With the time up here too, the submission is on its way already.
                    current == null || current.timeUp -> Unit
                    // The end came earlier than this device knew, in front of the student all the same.
                    state == AttemptState.Overdue -> onTimeUp()
                    else -> endClosed(accountId, id, QuizAttemptClosedException(e))
                }
            }
            updateAttempt(id) { it.copy(turning = false) }
        }
    }

    private fun attempt(id: AttemptId): AttemptUiState.InProgress? =
        (_attemptUi.value as? AttemptUiState.InProgress)?.takeIf { it.attemptId == id }

    /** The attempt with its answers, also after the student has left it. */
    private fun answersOf(id: AttemptId): AttemptUiState.InProgress? = attempt(id) ?: left[id]

    private fun updateAttempt(id: AttemptId, change: (AttemptUiState.InProgress) -> AttemptUiState.InProgress) {
        _attemptUi.update { if (it is AttemptUiState.InProgress && it.attemptId == id) change(it) else it }
        left[id]?.let { left[id] = change(it) }
    }

    /** Shows [page] as E-Learning has it, with what was answered on it since. */
    private suspend fun showPage(accountId: AccountId, page: AttemptPage) {
        keepNewest(accountId, page.attemptId)
        updateAttempt(page.attemptId) { it.showing(page) }
    }

    private fun AttemptUiState.InProgress.showing(page: AttemptPage): AttemptUiState.InProgress {
        val state = this
        heardFrom(page.attemptId)
        val (here, elsewhere) = state.answers.partition { answer -> page.questions.any { it.slot == answer.slot } }
        val (arrived, missing) = here.partition { it.hasArrived }
        val unsent = missing.comparedWith(page.questions)
        val end = page.endsAt
        return state.copy(
            page = page,
            // E-Learning drops blanks at the end, which the student may be about to type on from.
            answers = elsewhere + arrived.filter { it.differsInBlanks(page.questions) } + unsent.toSend,
            leftOut = state.leftOut + unsent.leftOut,
            // The teacher may have moved the end, or this device's clock was wrong.
            timeUp = state.timeUp && end != null && !elearningNow().isBefore(end),
        )
    }

    /**
     * Sends what hasn't arrived yet; true when E-Learning has everything and the attempt goes on.
     * One at a time, each with the answers of that moment. While they wait they are on this device.
     *
     * E-Learning's own clock decides what this is: a save, or once the time is up the submission
     * with these answers in it. Past the end nothing else may be asked about the attempt while
     * answers are missing: that would close it without them.
     */
    private suspend fun save(accountId: AccountId, id: AttemptId): Boolean {
        keepUnsent(accountId, id)
        return turns.ofPage(id) { saveInTurn(accountId, id, again = true).also { keepUnsent(accountId, id) } }
    }

    /** Has this device keep the answers E-Learning may not have, and no others, even if the app ends now. */
    private suspend fun keepUnsent(accountId: AccountId, id: AttemptId) = withContext(NonCancellable) {
        keeping.withLock {
            val state = answersOf(id) ?: return@withLock
            // The note on the question tells the student of one left out, unless the result takes its place.
            val isTold = attempt(id) != null && onScreen.value && !state.timeUp
            // Saving keeps them too, and says so when it can't.
            runCatching { keepDraft(accountId, id, state.answers.filterNot { it.hasArrived }, state.leftOut.map { it.slot }, isTold) }
        }
    }

    /**
     * Has this device keep what is typed by now, before an answer gives way to E-Learning's: of those
     * left out only what is kept here is told later, and that may be from before the last words.
     */
    private suspend fun keepNewest(accountId: AccountId, id: AttemptId) {
        do {
            val answers = answersOf(id)?.answers
            keepUnsent(accountId, id)
        } while (answersOf(id)?.answers != answers)
    }

    /**
     * Compares first when the attempt may have moved on elsewhere since E-Learning last answered: a
     * save doesn't notice what its web page has only saved on its own. Shortly after an answer, and
     * close to the end, the look must not hold up the save.
     */
    private suspend fun isUpToDate(accountId: AccountId, id: AttemptId): Boolean {
        val state = answersOf(id) ?: return false
        if (hasHeard(id, LOOK_AGAIN_S) || state.overdue || state.answers.all { it.hasArrived }) return true
        val ask = askNow(accountId, state)
        if (ask == Ask.No) return true
        val untilEnd = state.page.endsAt?.let { Duration.between(elearningNow(), it).seconds }
        // Past the end answers count for a minute only, also within a grace period.
        if (ask == Ask.Quickly || hasHeard(id, RECENT_S) || (untilEnd != null && untilEnd <= 0)) {
            catchUp(accountId, id, withinMs = QUICK_LOOK_MS)
            return true
        }
        // There is time to try again, but not to wait for one look until the end.
        return catchUp(accountId, id, withinMs = LOOK_MS.takeIf { untilEnd != null && untilEnd <= END_MARGIN_S })
    }

    private fun hasHeard(id: AttemptId, withinS: Long) = heardAt[id]?.plusSeconds(withinS)?.isAfter(elearningNow()) == true

    private suspend fun askNow(accountId: AccountId, state: AttemptUiState.InProgress): Ask =
        askNow(state.page.endsAt, observeQuiz(accountId, quizId).first().valueOrNull()?.gracePeriodSeconds)

    /**
     * Whether the attempt's page can be asked for: just around the end it would arrive too late, and have
     * E-Learning give up an attempt that it doesn't submit by itself. The teacher may have moved the end,
     * which the list tells as well.
     */
    private suspend fun canReload(accountId: AccountId, state: AttemptUiState.InProgress): Boolean {
        if (askNow(accountId, state) != Ask.No || isSubmittedByElearning(accountId)) return true
        runCatching { refreshAttempts(accountId, quizId) }
        return askNow(accountId, state.attemptId) != Ask.No
    }

    /** It is too late to ask what E-Learning has instead of these: they stay here, to be told. */
    private suspend fun giveWay(accountId: AccountId, id: AttemptId, answers: List<AttemptAnswer>): Boolean {
        keepNewest(accountId, id)
        updateAttempt(id) { state ->
            val (these, others) = state.answers.partition { answer -> answers.any { it.slot == answer.slot } }
            state.copy(
                answers = others,
                leftOut = state.leftOut + these.map { LeftOutAnswer(it.slot, it.text.orEmpty()) },
                // Nobody sees the note on the question any more.
                late = state.late || state.timeUp,
            )
        }
        return true
    }

    private suspend fun saveInTurn(accountId: AccountId, id: AttemptId, again: Boolean): Boolean {
        if (!isUpToDate(accountId, id)) {
            saveFailed(accountId, id, IOException("E-Learning couldn't be asked what it has"))
            return false
        }
        if (isOverByList(accountId, id)) return false
        val before = answersOf(id) ?: return false
        val unsent = before.answers.filterNot { it.hasArrived }
        if (unsent.isEmpty() && !before.timeUp) {
            updateAttempt(id) { it.copy(unsaved = false) }
            return true
        }
        try {
            if (!before.overdue) {
                markSent(id, unsent, arrived = false)
                val state = saveDraft(accountId, id, unsent.map { it.sent(it.fields, arrived = false) })
                // Past the end E-Learning may have left them aside; then they stay here to be told.
                val isIn = state == AttemptState.InProgress || (state != AttemptState.Abandoned && !isLate(before.page.endsAt))
                markSent(id, unsent, arrived = isIn)
                heardFrom(id)
                updateAttempt(id) { it.copy(unsaved = false, overdue = state == AttemptState.Overdue) }
                when (state) {
                    AttemptState.Overdue -> {
                        if (!isIn && unsent.isNotEmpty()) updateAttempt(id) { it.copy(late = true) }
                        val now = answersOf(id) ?: return false
                        if (!now.timeUp && attempt(id) == null) {
                            // The time didn't run out in front of the student: they submit it themselves.
                            keepUnsent(accountId, id)
                            left -= id
                            return false
                        }
                    }
                    AttemptState.Finished, AttemptState.Abandoned -> {
                        keepUnsent(accountId, id)
                        left -= id
                        if (attempt(id) != null) showResult(accountId, id, timeUp = true, ended = state)
                        return false
                    }
                    else -> {
                        // The next save needs the sequence numbers of now; another page brings its own.
                        attempt(id)?.takeIf { !it.turning && canReload(accountId, it) }
                            ?.let { showPage(accountId, loadAttemptPage(accountId, id, it.page.pageIndex)) }
                        if (attempt(id)?.timeUp == true) keepSaving(accountId, id)
                        return true
                    }
                }
            }
            // The time is up and the answers are in, but the attempt still has to be submitted.
            val ended = submitAttempt(accountId, id, emptyList(), true)
            keepUnsent(accountId, id)
            left -= id
            if (attempt(id) != null) showResult(accountId, id, timeUp = true, ended = ended)
        } catch (e: CancellationException) {
            throw e
        } catch (e: QuizAttemptClosedException) {
            closedWhileSaving(accountId, id, e)
        } catch (e: QuizAttemptOutOfStepException) {
            if (again && fitsAfterOwnSave(accountId, id, before)) return saveInTurn(accountId, id, again = true)
            val isSettled = again && if (askNow(accountId, before) == Ask.No) giveWay(accountId, id, unsent) else catchUp(accountId, id)
            if (isSettled) return saveInTurn(accountId, id, again = false)
            saveFailed(accountId, id, e)
        } catch (e: Exception) {
            if (before.timeUp) unclear += id
            saveFailed(accountId, id, e)
        }
        return false
    }

    /**
     * After a step at the end that got no answer the list is read before anything goes out again. True
     * when that isn't to be: the attempt has ended, or without the list nobody knows. Only answers that
     * are still missing don't wait long for it: they count for a minute, and E-Learning refuses them
     * by their number when they are there already.
     */
    private suspend fun isOverByList(accountId: AccountId, id: AttemptId): Boolean {
        val state = answersOf(id)?.takeIf { it.timeUp && id in unclear } ?: return false
        val isUrgent = !state.overdue && state.answers.any { !it.hasArrived }
        val listed = if (isUrgent) withTimeoutOrNull(QUICK_LOOK_MS) { stateByList(accountId, id) } else stateByList(accountId, id)
        if (listed == null && !isUrgent) {
            saveFailed(accountId, id, IOException("E-Learning couldn't be asked what became of the attempt"))
            return true
        }
        unclear -= id
        if (listed == AttemptState.Overdue && !isUrgent) updateAttempt(id) { it.copy(overdue = true) }
        if (listed != AttemptState.Finished && listed != AttemptState.Abandoned) return false
        keepUnsent(accountId, id)
        left -= id
        if (attempt(id) != null) showResult(accountId, id, timeUp = true, ended = listed)
        return true
    }

    private fun saveFailed(accountId: AccountId, id: AttemptId, cause: Exception) {
        heardAt -= id
        val state = attempt(id) ?: return
        // Those that arrived before the failure, as when only the page after them is missing.
        val missing = state.overdue || state.answers.any { !it.hasArrived }
        updateAttempt(id) { it.copy(unsaved = missing) }
        if (state.turning) oneShotChannel.trySend(QuizDetailOneShotEvent.RefreshFailed(cause))
        if (missing || state.timeUp) keepSaving(accountId, id)
    }

    private fun markSent(id: AttemptId, sent: List<AttemptAnswer>, arrived: Boolean) = updateAttempt(id) { state ->
        state.copy(answers = state.answers.map { answer ->
            sent.firstOrNull { it.slot == answer.slot }?.let { answer.sent(it.fields, arrived) } ?: answer
        })
    }

    /**
     * E-Learning refused what was sent of [before], which changed nothing there. Whether it may fit
     * after an earlier save whose answer got lost; guessed only when E-Learning itself can't be asked.
     */
    private suspend fun fitsAfterOwnSave(accountId: AccountId, id: AttemptId, before: AttemptUiState.InProgress): Boolean {
        val sent = before.answers.filterNot { it.hasArrived }.associateBy { it.slot }
        updateAttempt(id) { state ->
            state.copy(answers = state.answers.map { answer -> sent[answer.slot]?.let { answer.refused(it) } ?: answer })
        }
        when (askNow(accountId, before)) {
            Ask.Freely -> return false
            Ask.Quickly -> if (catchUp(accountId, id, withinMs = QUICK_LOOK_MS)) return true
            Ask.No -> Unit
        }
        val fitting = answersOf(id)?.answers?.filter { it.slot in sent }?.afterOwnSave() ?: return false
        updateAttempt(id) { state ->
            state.copy(answers = state.answers.map { answer -> fitting.firstOrNull { it.slot == answer.slot } ?: answer })
        }
        return true
    }

    /**
     * The attempt has moved on: elsewhere, or by a save of this device whose answer got lost. Takes
     * over what E-Learning has, and keeps the answers it has nothing newer for.
     */
    private suspend fun catchUp(accountId: AccountId, id: AttemptId, withinMs: Long? = null): Boolean {
        val questions = try {
            if (withinMs != null) quickLook(accountId, id, withinMs) ?: return false else loadAttemptQuestions(accountId, id)
        } catch (e: CancellationException) {
            throw e
        } catch (e: QuizAttemptClosedException) {
            closedWhileSaving(accountId, id, e)
            return false
        } catch (_: Exception) {
            return false
        }
        heardFrom(id)
        keepNewest(accountId, id)
        updateAttempt(id) { state ->
            val unsent = state.answers.filterNot { it.hasArrived }.comparedWith(questions)
            state.copy(
                page = state.page.copy(questions = state.page.questions.map { old -> questions.firstOrNull { it.slot == old.slot } ?: old }),
                answers = unsent.toSend,
                leftOut = state.leftOut + unsent.leftOut,
                // Nobody sees the note on the question any more.
                late = state.late || (state.timeUp && unsent.leftOut.isNotEmpty()),
            )
        }
        return answersOf(id) != null
    }

    /** Tries again only while the student has the attempt in front of them. */
    private fun keepSaving(accountId: AccountId, id: AttemptId) {
        if (retries.isRunningFor(id)) return
        retries?.second?.cancel()
        retries = id to viewModelScope.launch {
            while (true) {
                delay(SAVE_AGAIN_MS)
                onScreen.first { it }
                val state = attempt(id) ?: return@launch
                if (!state.unsaved && !state.timeUp) return@launch
                save(accountId, id)
            }
        }
    }

    /** Also a student who has left the attempt is told when it ended without their last answers. */
    private suspend fun closedWhileSaving(accountId: AccountId, id: AttemptId, cause: QuizAttemptClosedException) {
        if (attempt(id) != null) return endClosed(accountId, id, cause)
        // What is left stays on this device, and WaitingAnswers tells the student.
        if (left.remove(id)?.answers?.any { !it.hasArrived } != true) return
        runCatching { refreshAttempts(accountId, quizId) }
    }

    /** E-Learning had already ended the attempt: on to its review, or back to the quiz. */
    private suspend fun endClosed(accountId: AccountId, id: AttemptId, cause: QuizAttemptClosedException) =
        showResult(accountId, id, closed = cause)

    /**
     * @param timeUp The attempt was submitted because its time was up, and the student is told so.
     * @param ended What E-Learning made of the submission, where it said so.
     * @param closed E-Learning had ended the attempt before.
     */
    private suspend fun showResult(
        accountId: AccountId,
        id: AttemptId,
        timeUp: Boolean = false,
        late: Boolean = false,
        ended: AttemptState? = null,
        closed: QuizAttemptClosedException? = null,
    ) {
        // Typed while the submission was on its way, which didn't have it.
        var tooLate = late || attempt(id)?.hasLeftBehind == true
        keepUnsent(accountId, id)
        runCatching { refreshAttempts(accountId, quizId) }
        val review = runCatching { loadReview(accountId, id) }.getOrNull()
        // The page was still open for more until now.
        tooLate = tooLate || attempt(id)?.hasLeftBehind == true
        keepUnsent(accountId, id)
        val questions = review?.pages.orEmpty().flatMap { it.questions }
        val (arrived, missing) = observeDraftAnswers(accountId, id).first().partition { it.isIn(questions) == true }
        dropKept(accountId, id, arrived)
        // WaitingAnswers shows them, so nothing here says that something may be missing.
        val isShown = missing.any { it.text != null && it.leftOut != LeftOut.Told }
        val attempt = observeAttempts(accountId, quizId).first().valueOrNull()?.firstOrNull { it.id == id }
        if (ended == AttemptState.Abandoned || attempt?.state == AttemptState.Abandoned) {
            oneShotChannel.trySend(QuizDetailOneShotEvent.NotSubmitted)
        } else if (closed != null) {
            if (!isShown) oneShotChannel.trySend(QuizDetailOneShotEvent.AttemptClosed(closed))
        } else if (timeUp) {
            val quiz = observeQuiz(accountId, quizId).first().valueOrNull()
            // E-Learning notes the end itself when the last answers came too late for it.
            val isDoubtful = tooLate || (attempt?.timeFinish != null && attempt.timeFinish == quiz?.endOf(attempt))
            oneShotChannel.trySend(QuizDetailOneShotEvent.TimeUp(late = isDoubtful && !isShown && review == null))
        }
        _attemptUi.value = review?.let { AttemptUiState.Reviewing(it) } ?: AttemptUiState.Idle
    }

    /** Whether answers of the attempt came too late, or never went. */
    private val AttemptUiState.InProgress.hasLeftBehind get() = late || answers.any { !it.hasArrived }

    /** The attempt came to the front or left it; on leaving, what hasn't arrived is sent once more. */
    fun onScreen(shown: Boolean) {
        onScreen.value = shown
        if (!shown) return onSaveDraft()
        // What gave way while nobody was looking is seen now.
        val id = (_attemptUi.value as? AttemptUiState.InProgress)?.takeIf { it.leftOut.isNotEmpty() }?.attemptId ?: return
        viewModelScope.launch { keepUnsent(activeAccountId.filterNotNull().first(), id) }
    }

    /** The time is up: what is there goes to E-Learning, which submits the attempt if it agrees. */
    fun onTimeUp() {
        val current = _attemptUi.value as? AttemptUiState.InProgress ?: return
        if (current.timeUp) return
        updateAttempt(current.attemptId) { it.copy(timeUp = true) }
        onSaveDraft()
    }

    fun setAnswer(slot: Int, fields: Map<String, String>) {
        val current = _attemptUi.value as? AttemptUiState.InProgress ?: return
        val updated = current.answers.toMutableList()
        val index = updated.indexOfFirst { it.slot == slot }
        val question = current.page.questions.firstOrNull { it.slot == slot }
        val known = if (index >= 0) updated[index].known else question?.let { listOf(it.onElearning()) }
        val newAnswer = AttemptAnswer(
            slot = slot,
            fields = fields,
            known = known,
            text = question?.textOf(fields),
            number = question?.number,
        )
        if (index >= 0) updated[index] = newAnswer else updated.add(newAnswer)
        _attemptUi.value = current.copy(answers = updated, leftOut = current.leftOut.filterNot { it.slot == slot })
        // After the end only what is already there counts, so nothing waits for long.
        if (autosave.isRunningFor(current.attemptId)) return
        autosave?.second?.cancel()
        autosave = current.attemptId to viewModelScope.launch {
            delay(AUTOSAVE_MS)
            // On its own, for what is typed meanwhile to have its minute too.
            onSaveDraft()
        }
    }

    private fun Pair<AttemptId, Job>?.isRunningFor(id: AttemptId) = this != null && first == id && second.isActive

    fun toggleFlag(slot: Int) {
        val current = _attemptUi.value as? AttemptUiState.InProgress ?: return
        val flagged = current.flagged.toMutableSet()
        if (!flagged.add(slot)) flagged.remove(slot)
        _attemptUi.value = current.copy(flagged = flagged)
    }

    fun onSaveDraft() {
        val current = _attemptUi.value as? AttemptUiState.InProgress ?: return
        viewModelScope.launch {
            save(activeAccountId.filterNotNull().first(), current.attemptId)
        }
    }

    /** Submits with the answers that haven't arrived yet; those already there stay as they are. */
    fun onSubmit() {
        val current = _attemptUi.value as? AttemptUiState.InProgress ?: return
        val id = current.attemptId
        viewModelScope.launch {
            val accountId = activeAccountId.filterNotNull().first()
            keepUnsent(accountId, id)
            turns.ofPage(id) { submitInTurn(accountId, id) }
        }
    }

    private suspend fun submitInTurn(accountId: AccountId, id: AttemptId) {
        isUpToDate(accountId, id)
        val before = attempt(id) ?: return
        val unsent = before.answers.filterNot { it.hasArrived }
        markSent(id, unsent, arrived = false)
        val asked = attempt(id) ?: return
        _attemptUi.value = AttemptUiState.Submitting(id)
        try {
            val ended = submitAttempt(accountId, id, unsent, false)
            if (ended != AttemptState.Abandoned) dropArrived(accountId, id, unsent.map { it.slot })
            if (ended != AttemptState.Abandoned) oneShotChannel.trySend(QuizDetailOneShotEvent.AttemptSubmitted(id))
            showResult(accountId, id, ended = ended)
        } catch (e: CancellationException) {
            throw e
        } catch (e: QuizAttemptClosedException) {
            // Also when an earlier submission arrived but its answer didn't.
            endClosed(accountId, id, e)
        } catch (e: Exception) {
            _attemptUi.value = asked
            if (e is QuizAttemptOutOfStepException) {
                if (fitsAfterOwnSave(accountId, id, before)) return submitInTurn(accountId, id)
                if (askNow(accountId, before) != Ask.No) catchUp(accountId, id)
            }
            saveFailed(accountId, id, e)
            oneShotChannel.trySend(QuizDetailOneShotEvent.RefreshFailed(e))
        }
    }

    fun viewReview(attemptId: AttemptId) {
        if (_attemptUi.value != AttemptUiState.Idle) return
        _attemptUi.value = AttemptUiState.Loading
        viewModelScope.launch {
            val accountId = activeAccountId.filterNotNull().first()
            runCatching { loadReview(accountId, attemptId) }
                .onSuccess { _attemptUi.value = AttemptUiState.Reviewing(it) }
                .onFailure {
                    _attemptUi.value = AttemptUiState.Idle
                    oneShotChannel.trySend(QuizDetailOneShotEvent.RefreshFailed(it))
                }
        }
    }

    fun closeAttempt() {
        autosave?.second?.cancel()
        (_attemptUi.value as? AttemptUiState.InProgress)?.let { left[it.attemptId] = it }
        _attemptUi.value = AttemptUiState.Idle
    }

    private companion object {
        const val KEY_QUIZ_ID = "quizId"
        const val SAVE_AGAIN_MS = 15_000L
        const val AUTOSAVE_MS = 60_000L
        const val END_MARGIN_S = 120L
        const val ASK_BEFORE_END_S = 20L

        /** A quick look must have arrived before the end, also by a clock that is a few seconds off. */
        const val QUICK_BEFORE_END_S = 8L
        const val QUICK_LOOK_MS = 3_000L
        const val LOOK_MS = 10_000L
        const val LOOK_AGAIN_S = 20L
        const val RECENT_S = 120L

        /** E-Learning takes answers for a while after the end, usually a minute; nobody says how long. */
        const val LATE_S = 10L

        /** How far E-Learning's clock, as this device knows it, can be off. */
        const val CLOCK_OFF_S = 5L
        const val STATE_KEEP_ALIVE_MS = 5_000L
    }
}
