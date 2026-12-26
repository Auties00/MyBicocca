package it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail

import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.core.state.SyncStatus
import it.attendance100.mybicocca.core.state.valueOrNull
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.elearning.quiz.AttemptAnswer
import it.attendance100.mybicocca.domain.model.elearning.quiz.AttemptId
import it.attendance100.mybicocca.domain.model.elearning.quiz.AttemptPage
import it.attendance100.mybicocca.domain.model.elearning.quiz.AttemptState
import it.attendance100.mybicocca.domain.model.elearning.quiz.BestGrade
import it.attendance100.mybicocca.domain.model.elearning.quiz.Quiz
import it.attendance100.mybicocca.domain.model.elearning.quiz.QuizAttempt
import it.attendance100.mybicocca.domain.model.elearning.quiz.QuizAttemptClosedException
import it.attendance100.mybicocca.domain.model.elearning.quiz.QuizAttemptOutOfStepException
import it.attendance100.mybicocca.domain.model.elearning.quiz.QuizId
import it.attendance100.mybicocca.domain.model.elearning.quiz.endOf
import it.attendance100.mybicocca.domain.usecase.account.ObserveActiveAccountUseCase
import it.attendance100.mybicocca.domain.usecase.elearning.quiz.ElearningTimeUseCase
import it.attendance100.mybicocca.domain.usecase.elearning.quiz.KeepQuizDraftUseCase
import it.attendance100.mybicocca.domain.usecase.elearning.quiz.LoadAttemptPageUseCase
import it.attendance100.mybicocca.domain.usecase.elearning.quiz.LoadAttemptQuestionsUseCase
import it.attendance100.mybicocca.domain.usecase.elearning.quiz.LoadAttemptReviewUseCase
import it.attendance100.mybicocca.domain.usecase.elearning.quiz.ObserveDraftAnswersUseCase
import it.attendance100.mybicocca.domain.usecase.elearning.quiz.ObserveQuizAttemptsUseCase
import it.attendance100.mybicocca.domain.usecase.elearning.quiz.ObserveQuizBestGradeUseCase
import it.attendance100.mybicocca.domain.usecase.elearning.quiz.ObserveQuizUseCase
import it.attendance100.mybicocca.domain.usecase.elearning.quiz.RefreshQuizAttemptsUseCase
import it.attendance100.mybicocca.domain.usecase.elearning.quiz.SaveQuizDraftUseCase
import it.attendance100.mybicocca.domain.usecase.elearning.quiz.StartQuizAttemptUseCase
import it.attendance100.mybicocca.domain.usecase.elearning.quiz.SubmitQuizAttemptUseCase
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail.ext.UnsentAnswers
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail.ext.comparedWith
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail.ext.differsInBlanks
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail.ext.hasArrived
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail.ext.onElearning
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail.ext.parseQuestion
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail.ext.sent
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
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import dagger.assisted.Assisted
import dagger.assisted.AssistedFactory
import dagger.assisted.AssistedInject
import it.attendance100.mybicocca.ui.navigation.route.SheetRoute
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
 * [resumeAttempt] reopens an in-progress one; [loadPage] moves between server pages, with
 * answers and flags accumulating across pages; [setAnswer] and [toggleFlag] mutate the live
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
    private val startAttempt: StartQuizAttemptUseCase,
    private val loadAttemptPage: LoadAttemptPageUseCase,
    private val saveDraft: SaveQuizDraftUseCase,
    private val keepDraft: KeepQuizDraftUseCase,
    private val observeDraftAnswers: ObserveDraftAnswersUseCase,
    private val loadAttemptQuestions: LoadAttemptQuestionsUseCase,
    private val elearningTime: ElearningTimeUseCase,
    private val submitAttempt: SubmitQuizAttemptUseCase,
    private val loadReview: LoadAttemptReviewUseCase,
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

    private val saving = Mutex()
    private val keeping = Mutex()

    /** Attempts the student has left while their answers were still on the way. */
    private val left = mutableMapOf<AttemptId, AttemptUiState.InProgress>()
    private var retries: Pair<AttemptId, Job>? = null
    private var autosave: Pair<AttemptId, Job>? = null
    private val onScreen = MutableStateFlow(true)

    private val oneShotChannel = Channel<QuizDetailOneShotEvent>(Channel.BUFFERED)
    val oneShotEvents: Flow<QuizDetailOneShotEvent> = oneShotChannel.receiveAsFlow()

    init {
        viewModelScope.launch {
            activeAccountId.filterNotNull().distinctUntilChanged().collect { id ->
                runRefresh(id)
            }
        }
    }

    private suspend fun runRefresh(accountId: AccountId) {
        _syncStatus.value = SyncStatus.Refreshing
        runCatching { refreshAttempts(accountId, quizId) }
            .onSuccess { _syncStatus.value = SyncStatus.Idle }
            .onFailure {
                _syncStatus.value = SyncStatus.Failed(it)
                oneShotChannel.trySend(QuizDetailOneShotEvent.RefreshFailed(it))
            }
    }

    fun pullToRefresh() {
        viewModelScope.launch { runRefresh(activeAccountId.filterNotNull().first()) }
    }

    fun onStartAttempt() {
        viewModelScope.launch {
            val accountId = activeAccountId.filterNotNull().first()
            _attemptUi.value = AttemptUiState.Loading
            runCatching { startAttempt(accountId, quizId) }
                .onSuccess { id ->
                    oneShotChannel.trySend(QuizDetailOneShotEvent.AttemptStarted(id))
                    // Also an attempt that was already open, with answers kept from it.
                    reopen(accountId, id)
                }
                .onFailure {
                    _attemptUi.value = AttemptUiState.Idle
                    oneShotChannel.trySend(QuizDetailOneShotEvent.RefreshFailed(it))
                }
        }
    }

    /**
     * Reopens an attempt with the answers that never reached E-Learning and sends them, unless it
     * has other ones by now. Without its word on that, the attempt doesn't open.
     *
     * Past the end, asking for the attempt would close it without those answers: then they go first.
     * One that E-Learning keeps open only to be submitted is submitted.
     */
    fun resumeAttempt(id: AttemptId) {
        if (_attemptUi.value == AttemptUiState.Idle) _attemptUi.value = AttemptUiState.Resuming
        viewModelScope.launch { reopen(activeAccountId.filterNotNull().first(), id) }
    }

    private suspend fun reopen(accountId: AccountId, id: AttemptId) {
        // What was sent on leaving arrives first: it would pass for somebody else's answer.
        // Asked for twice on a slow line, it is open by then, perhaps with something typed.
        saving.withLock { if (attempt(id) == null) reopenInTurn(accountId, id) }
        if (attempt(id)?.answers?.isNotEmpty() == true) save(accountId, id)
    }

    private suspend fun reopenInTurn(accountId: AccountId, id: AttemptId) = try {
        left -= id
        val kept = observeDraftAnswers(accountId, id).first()
        var late = false
        var outOfStep = false
        val state = if (isOverdue(accountId, id) || (kept.isNotEmpty() && mayHaveEnded(accountId, id))) {
            try {
                saveDraft(accountId, id, kept)
            } catch (_: QuizAttemptOutOfStepException) {
                outOfStep = true
                val unsent = kept.comparedWith(loadAttemptQuestions(accountId, id))
                late = unsent.leftOut.isNotEmpty()
                saveDraft(accountId, id, unsent.toSend)
            }
        } else null
        when (state) {
            null -> open(accountId, id, kept)
            AttemptState.Overdue -> {
                late = late || (kept.isNotEmpty() && isLate(endOf(accountId, id)))
                submitAttempt(accountId, id, emptyList(), true)
                showResult(accountId, id, timeUp = true, late = late)
            }
            AttemptState.Finished, AttemptState.Abandoned -> showResult(accountId, id, timeUp = true, late = late)
            else -> open(accountId, id, if (outOfStep) kept else emptyList())
        }
    } catch (e: CancellationException) {
        throw e
    } catch (e: QuizAttemptClosedException) {
        endClosed(accountId, id, e)
    } catch (e: Exception) {
        // When it can't be opened, the student is back at the quiz.
        _attemptUi.value = AttemptUiState.Idle
        oneShotChannel.trySend(QuizDetailOneShotEvent.RefreshFailed(e))
    }

    private suspend fun open(accountId: AccountId, id: AttemptId, kept: List<AttemptAnswer>) {
        val unsent = if (kept.isEmpty()) UnsentAnswers(emptyList(), emptyList())
        else kept.comparedWith(loadAttemptQuestions(accountId, id))
        val page = loadAttemptPage(accountId, id, 0)
        _attemptUi.value = AttemptUiState.InProgress(id, page, unsent.toSend, flagged = emptySet(), leftOut = unsent.leftOut)
    }

    /** Whether the attempt's time is up, nearly up or unknown, by E-Learning's clock. */
    private suspend fun mayHaveEnded(accountId: AccountId, id: AttemptId): Boolean {
        val quiz = observeQuiz(accountId, quizId).first().valueOrNull() ?: return true
        val attempt = observeAttempts(accountId, quizId).first().valueOrNull()?.firstOrNull { it.id == id } ?: return true
        if (attempt.state != AttemptState.InProgress) return true
        val end = quiz.endOf(attempt) ?: return false
        return elearningNow().isAfter(end.minusSeconds(END_MARGIN_S))
    }

    private suspend fun isOverdue(accountId: AccountId, id: AttemptId): Boolean =
        observeAttempts(accountId, quizId).first().valueOrNull()?.firstOrNull { it.id == id }?.state == AttemptState.Overdue

    private suspend fun endOf(accountId: AccountId, id: AttemptId): Instant? {
        val attempt = observeAttempts(accountId, quizId).first().valueOrNull()?.firstOrNull { it.id == id } ?: return null
        return observeQuiz(accountId, quizId).first().valueOrNull()?.endOf(attempt)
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
                if (save(accountId, id) && attempt(id) != null) showPage(loadAttemptPage(accountId, id, page))
            } catch (e: CancellationException) {
                throw e
            } catch (e: QuizAttemptClosedException) {
                if (attempt(id) != null) endClosed(accountId, id, e)
            } catch (e: Exception) {
                oneShotChannel.trySend(QuizDetailOneShotEvent.RefreshFailed(e))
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
    private fun showPage(page: AttemptPage) = updateAttempt(page.attemptId) { state ->
        val (here, elsewhere) = state.answers.partition { answer -> page.questions.any { it.slot == answer.slot } }
        val (arrived, missing) = here.partition { it.hasArrived }
        val unsent = missing.comparedWith(page.questions)
        val end = page.endsAt
        state.copy(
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
        return saving.withLock { saveInTurn(accountId, id, again = true).also { keepUnsent(accountId, id) } }
    }

    /** Has this device keep the answers E-Learning may not have, and no others, even if the app ends now. */
    private suspend fun keepUnsent(accountId: AccountId, id: AttemptId) = withContext(NonCancellable) {
        keeping.withLock {
            val state = answersOf(id) ?: return@withLock
            // Saving keeps them too, and says so when it can't.
            runCatching { keepDraft(accountId, id, state.answers.filterNot { it.hasArrived }, state.leftOut.map { it.slot }) }
        }
    }

    private suspend fun saveInTurn(accountId: AccountId, id: AttemptId, again: Boolean): Boolean {
        val before = answersOf(id) ?: return false
        val unsent = before.answers.filterNot { it.hasArrived }
        if (unsent.isEmpty() && !before.timeUp) return true
        try {
            if (!before.overdue) {
                markSent(id, unsent, arrived = false)
                val state = saveDraft(accountId, id, unsent.map { it.sent(it.fields, arrived = false) })
                markSent(id, unsent, arrived = true)
                updateAttempt(id) { it.copy(unsaved = false, overdue = state == AttemptState.Overdue) }
                when (state) {
                    AttemptState.Overdue ->
                        if (unsent.isNotEmpty() && isLate(before.page.endsAt)) updateAttempt(id) { it.copy(late = true) }
                    AttemptState.Finished, AttemptState.Abandoned -> {
                        left -= id
                        if (attempt(id) != null) showResult(accountId, id, timeUp = true)
                        return false
                    }
                    else -> {
                        // The next save needs the sequence numbers of now; another page brings its own.
                        attempt(id)?.takeIf { !it.turning }?.let { showPage(loadAttemptPage(accountId, id, it.page.pageIndex)) }
                        if (attempt(id)?.timeUp == true) keepSaving(accountId, id)
                        return true
                    }
                }
            }
            // The time is up and the answers are in, but the attempt still has to be submitted.
            submitAttempt(accountId, id, emptyList(), true)
            left -= id
            if (attempt(id) != null) showResult(accountId, id, timeUp = true)
        } catch (e: CancellationException) {
            throw e
        } catch (e: QuizAttemptClosedException) {
            if (attempt(id) != null) endClosed(accountId, id, e)
        } catch (e: QuizAttemptOutOfStepException) {
            if (again && catchUp(accountId, id)) return saveInTurn(accountId, id, again = false)
            saveFailed(accountId, id, e)
        } catch (e: Exception) {
            saveFailed(accountId, id, e)
        }
        return false
    }

    private fun saveFailed(accountId: AccountId, id: AttemptId, cause: Exception) {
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
     * The attempt has moved on: elsewhere, or by a save of this device whose answer got lost. Takes
     * over what E-Learning has, and keeps the answers it has nothing newer for.
     */
    private suspend fun catchUp(accountId: AccountId, id: AttemptId): Boolean {
        val questions = try {
            loadAttemptQuestions(accountId, id)
        } catch (e: CancellationException) {
            throw e
        } catch (e: QuizAttemptClosedException) {
            if (attempt(id) != null) endClosed(accountId, id, e)
            return false
        } catch (_: Exception) {
            return false
        }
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

    /** E-Learning had already ended the attempt: on to its review, or back to the quiz. */
    private suspend fun endClosed(accountId: AccountId, id: AttemptId, cause: QuizAttemptClosedException) {
        oneShotChannel.trySend(QuizDetailOneShotEvent.AttemptClosed(cause))
        showResult(accountId, id)
    }

    /** @param timeUp The attempt was submitted because its time was up, and the student is told so. */
    private suspend fun showResult(accountId: AccountId, id: AttemptId, timeUp: Boolean = false, late: Boolean = false) {
        // Typed while the submission was on its way, which didn't have it.
        val tooLate = late || attempt(id)?.let { state -> state.late || state.answers.any { !it.hasArrived } } == true
        runCatching { refreshAttempts(accountId, quizId) }
        if (timeUp) {
            val quiz = observeQuiz(accountId, quizId).first().valueOrNull()
            val attempt = observeAttempts(accountId, quizId).first().valueOrNull()?.firstOrNull { it.id == id }
            // E-Learning notes the end itself when the last answers came too late for it.
            val warn = tooLate || attempt?.state == AttemptState.Abandoned ||
                (attempt?.timeFinish != null && attempt.timeFinish == quiz?.endOf(attempt))
            oneShotChannel.trySend(QuizDetailOneShotEvent.TimeUp(warn))
        }
        runCatching { loadReview(accountId, id) }
            .onSuccess { _attemptUi.value = AttemptUiState.Reviewing(it) }
            .onFailure { _attemptUi.value = AttemptUiState.Idle }
    }

    /** The attempt came to the front or left it; on leaving, what hasn't arrived is sent once more. */
    fun onScreen(shown: Boolean) {
        onScreen.value = shown
        if (!shown) onSaveDraft()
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
        val known = if (index >= 0) updated[index].known else question?.let { listOf(it.parseQuestion().model.onElearning()) }
        val newAnswer = AttemptAnswer(slot = slot, fields = fields, known = known)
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
            saving.withLock {
                val before = attempt(id) ?: return@launch
                val unsent = before.answers.filterNot { it.hasArrived }
                markSent(id, unsent, arrived = false)
                val asked = attempt(id) ?: return@launch
                _attemptUi.value = AttemptUiState.Submitting(id)
                try {
                    submitAttempt(accountId, id, unsent, false)
                    oneShotChannel.trySend(QuizDetailOneShotEvent.AttemptSubmitted(id))
                    showResult(accountId, id)
                } catch (e: CancellationException) {
                    throw e
                } catch (e: QuizAttemptClosedException) {
                    // Also when an earlier submission arrived but its answer didn't.
                    endClosed(accountId, id, e)
                } catch (e: Exception) {
                    _attemptUi.value = asked
                    if (e is QuizAttemptOutOfStepException) catchUp(accountId, id)
                    saveFailed(accountId, id, e)
                    oneShotChannel.trySend(QuizDetailOneShotEvent.RefreshFailed(e))
                }
            }
        }
    }

    fun viewReview(attemptId: AttemptId) {
        viewModelScope.launch {
            val accountId = activeAccountId.filterNotNull().first()
            _attemptUi.value = AttemptUiState.Loading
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

        /** E-Learning takes answers for a while after the end, usually a minute; nobody says how long. */
        const val LATE_S = 10L
        const val STATE_KEEP_ALIVE_MS = 5_000L
    }
}
