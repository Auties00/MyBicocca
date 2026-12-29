package it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail

import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.elearning.quiz.AttemptAnswer
import it.attendance100.mybicocca.domain.model.elearning.quiz.AttemptId
import it.attendance100.mybicocca.domain.model.elearning.quiz.AttemptQuestion
import it.attendance100.mybicocca.domain.model.elearning.quiz.AttemptState
import it.attendance100.mybicocca.domain.model.elearning.quiz.KeptAnswers
import it.attendance100.mybicocca.domain.model.elearning.quiz.LeftOut
import it.attendance100.mybicocca.domain.model.elearning.quiz.QuizAttempt
import it.attendance100.mybicocca.domain.model.elearning.quiz.QuizAttemptClosedException
import it.attendance100.mybicocca.domain.model.elearning.quiz.QuizAttemptOutOfStepException
import it.attendance100.mybicocca.domain.model.elearning.quiz.QuizId
import it.attendance100.mybicocca.domain.model.elearning.quiz.QuizNotAccessibleException
import it.attendance100.mybicocca.domain.model.elearning.quiz.endOf
import it.attendance100.mybicocca.domain.usecase.account.ObserveActiveAccountUseCase
import it.attendance100.mybicocca.domain.usecase.connectivity.ObserveConnectivityUseCase
import it.attendance100.mybicocca.domain.usecase.elearning.quiz.DropKeptAnswersUseCase
import it.attendance100.mybicocca.domain.usecase.elearning.quiz.ElearningTimeUseCase
import it.attendance100.mybicocca.domain.usecase.elearning.quiz.LeaveOutAnswersUseCase
import it.attendance100.mybicocca.domain.usecase.elearning.quiz.LoadAttemptQuestionsUseCase
import it.attendance100.mybicocca.domain.usecase.elearning.quiz.LoadAttemptReviewUseCase
import it.attendance100.mybicocca.domain.usecase.elearning.quiz.ObserveKeptAnswersUseCase
import it.attendance100.mybicocca.domain.usecase.elearning.quiz.ObserveQuizAttemptsUseCase
import it.attendance100.mybicocca.domain.usecase.elearning.quiz.ObserveQuizUseCase
import it.attendance100.mybicocca.domain.usecase.elearning.quiz.RefreshQuizAttemptsUseCase
import it.attendance100.mybicocca.domain.usecase.elearning.quiz.SaveQuizDraftUseCase
import it.attendance100.mybicocca.domain.usecase.elearning.quiz.WaitingAnswersToldUseCase
import it.attendance100.mybicocca.core.state.valueOrNull
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail.ext.comparedWith
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail.ext.isIn
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail.ext.sent
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import java.io.IOException
import java.time.Instant
import javax.inject.Inject
import javax.inject.Singleton

/** An answer that stayed on this device, as the student is told about it. */
data class EndedAnswer(val slot: Int, val number: String?, val text: String)

/**
 * An attempt that ended with answers left on this device, or that they can't reach any more.
 *
 * @property missing Those E-Learning surely doesn't have.
 * @property unsure Those it may not have; it doesn't show them, as when the teacher hides the review.
 * @property replaced Those it has newer ones for, given elsewhere.
 * @property waiting Those of an attempt that hasn't ended, as far as anybody knows, but whose quiz is hidden.
 */
data class EndedAttempt(
    val accountId: AccountId,
    val attemptId: AttemptId,
    val quizName: String?,
    val missing: List<EndedAnswer>,
    val unsure: List<EndedAnswer>,
    val replaced: List<EndedAnswer>,
    val kept: List<AttemptAnswer>,
    val waiting: List<EndedAnswer> = emptyList(),
)

/**
 * Sends the answers that stayed on this device, wherever in the app the student is, while it is in
 * front and online. It only ever saves answers of an attempt that is surely still running: it starts,
 * opens and submits none, and asks nothing about one whose time is up, which could end it. An answer
 * goes only after a look at what E-Learning has, and not where it has a newer one.
 *
 * What is left once an attempt has ended waits in [ended] for the student to see it.
 */
@Singleton
class WaitingAnswers @Inject constructor(
    private val observeActiveAccount: ObserveActiveAccountUseCase,
    private val observeConnectivity: ObserveConnectivityUseCase,
    private val observeKept: ObserveKeptAnswersUseCase,
    private val observeQuiz: ObserveQuizUseCase,
    private val observeAttempts: ObserveQuizAttemptsUseCase,
    private val refreshAttempts: RefreshQuizAttemptsUseCase,
    private val loadQuestions: LoadAttemptQuestionsUseCase,
    private val loadReview: LoadAttemptReviewUseCase,
    private val saveDraft: SaveQuizDraftUseCase,
    private val leaveOut: LeaveOutAnswersUseCase,
    private val dropKept: DropKeptAnswersUseCase,
    private val waitingTold: WaitingAnswersToldUseCase,
    private val elearningTime: ElearningTimeUseCase,
    private val turns: AttemptTurns,
) {
    private val found = MutableStateFlow<List<EndedAttempt>>(emptyList())
    private var started = false

    /** The first ended attempt to tell the active account about, while none is open. */
    val ended: Flow<EndedAttempt?> = combine(found, activeAccount(), turns.open) { found, account, open ->
        found.firstOrNull { it.accountId == account }.takeIf { open.isEmpty() }
    }.distinctUntilChanged()

    /** Idempotent: the activity's onCreate can run more than once per process. */
    fun start(scope: CoroutineScope, isInFront: Flow<Boolean>) {
        if (started) return
        started = true
        scope.launch {
            combine(activeAccount(), observeConnectivity(), isInFront) { account, online, inFront ->
                account.takeIf { online && inFront }
            }.distinctUntilChanged().collectLatest { if (it != null) watch(it) }
        }
    }

    /** The student has seen what is left of the attempt; what still waits for its quiz stays. */
    suspend fun seen(attempt: EndedAttempt) {
        dropKept(attempt.accountId, attempt.attemptId, attempt.kept)
        if (attempt.waiting.isNotEmpty()) waitingTold(attempt.accountId, attempt.attemptId)
        takeBack(attempt.accountId, attempt.attemptId)
    }

    private fun takeBack(accountId: AccountId, attemptId: AttemptId) =
        found.update { all -> all.filterNot { it.attemptId == attemptId && it.accountId == accountId } }

    private fun activeAccount() = observeActiveAccount().map { it?.id }.distinctUntilChanged()

    private suspend fun watch(accountId: AccountId) {
        val kept = combine(observeKept(accountId), turns.open) { kept, open -> kept.filter { it.attemptId !in open } }
            .distinctUntilChanged()
        var pause = PAUSE_MS
        while (true) {
            val before = kept.first { it.isNotEmpty() }
            val outcomes = before.map { settle(accountId, it) }
            // A hidden quiz fails every time, which must not slow the others down.
            if (Outcome.Waits in outcomes || Outcome.Failed !in outcomes) pause = PAUSE_MS
            // Another attempt may have left answers here in the meantime.
            if (outcomes.all { it == Outcome.Done }) {
                kept.first { it != before }
            } else {
                val left = kept.first()
                val isNew = left.any { now -> before.none { it.attemptId == now.attemptId } }
                if (!isNew) withTimeoutOrNull(pause) { kept.first { it != left } }
            }
            if (Outcome.Failed in outcomes) pause = minOf(pause * 2, LONGEST_PAUSE_MS)
        }
    }

    private enum class Outcome { Done, Waits, Failed }

    private suspend fun settle(accountId: AccountId, kept: KeptAnswers): Outcome = try {
        val quizId = kept.quizId
        // Without its quiz there is no way to ask how the attempt stands without touching it.
        if (quizId == null) Outcome.Done else {
            refreshAttempts(accountId, quizId)
            val attempt = observeAttempts(accountId, quizId).first().valueOrNull()?.firstOrNull { it.id == kept.attemptId }
            if (attempt?.state == AttemptState.InProgress || attempt?.state == AttemptState.Overdue) takeBack(accountId, kept.attemptId)
            when (attempt?.state) {
                AttemptState.InProgress ->
                    if (kept.answers.none { it.leftOut == LeftOut.No }) Outcome.Done else send(accountId, quizId, attempt)
                // They go along when the student submits it.
                AttemptState.Overdue -> Outcome.Done
                AttemptState.Finished, AttemptState.Abandoned, null -> tell(accountId, kept, attempt)
                else -> Outcome.Done
            }
        }
    } catch (e: CancellationException) {
        throw e
    } catch (_: QuizAttemptOutOfStepException) {
        Outcome.Waits
    } catch (_: QuizAttemptClosedException) {
        Outcome.Waits
    } catch (_: QuizNotAccessibleException) {
        // A notice from before the quiz was hidden knows more.
        val isTold = found.value.any { it.attemptId == kept.attemptId && it.accountId == accountId }
        val until = takenUntil(accountId, kept)
        when {
            isTold -> Unit
            until == null -> tellWaiting(accountId, kept)
            elearningTime().isAfter(until) -> tell(accountId, kept, null)
        }
        // The teacher may show it again.
        Outcome.Failed
    } catch (_: Exception) {
        Outcome.Failed
    }

    private suspend fun send(accountId: AccountId, quizId: QuizId, attempt: QuizAttempt): Outcome {
        val quiz = observeQuiz(accountId, quizId).first().valueOrNull()
        // Its own settings may say more than the list; without either nothing is known about the end.
        if (quiz == null && attempt.endsAt == null) return Outcome.Failed
        val end = attempt.endsAt ?: quiz?.endOf(attempt)
        return turns.inBackground(attempt.id) { isWanted ->
            val answers = observeKept(accountId).first().firstOrNull { it.attemptId == attempt.id }
                ?.answers.orEmpty().filter { it.leftOut == LeftOut.No }
            if (answers.isEmpty()) return@inBackground Outcome.Done
            // A question that arrives after the end would end the attempt without the answers.
            if (!isBefore(end, ASK_BEFORE_END_S)) return@inBackground Outcome.Waits
            val questions = withTimeoutOrNull(ASK_AT_MOST_MS) { loadQuestions(accountId, attempt.id) }
                ?: return@inBackground Outcome.Failed
            val compared = answers.comparedWith(questions)
            dropKept(accountId, attempt.id, compared.arrived)
            if (compared.leftOut.isNotEmpty()) leaveOut(accountId, attempt.id, compared.leftOut.map { it.slot })
            val (busy, free) = compared.toSend.partition { it.isWorkedOnElsewhere(questions) }
            if (free.isNotEmpty()) {
                if (isWanted() || !isBefore(end, 0)) return@inBackground Outcome.Waits
                val state = saveDraft(accountId, attempt.id, free.map { it.sent(it.fields, arrived = false) })
                // In the very last moment E-Learning ends the attempt with it; what stayed is told next.
                if (state == AttemptState.Finished || state == AttemptState.Abandoned) return@inBackground Outcome.Waits
            }
            if (busy.isEmpty()) Outcome.Done else Outcome.Waits
        } ?: Outcome.Waits
    }

    /**
     * Whether somebody has the web page with this question open and typed there lately. A save from
     * here would make that page's next one fail, with everything on it.
     */
    private fun AttemptAnswer.isWorkedOnElsewhere(questions: List<AttemptQuestion>): Boolean {
        val page = questions.firstOrNull { it.slot == slot }?.pageIndex
        return questions.any {
            it.pageIndex == page && it.isAutosaved &&
                it.lastActionAt?.plusSeconds(WORKED_ON_S)?.isAfter(elearningTime()) != false
        }
    }

    /** Until when something can reach the attempt; null when this device doesn't know of an end. */
    private suspend fun takenUntil(accountId: AccountId, kept: KeptAnswers): Instant? {
        val quizId = kept.quizId ?: return null
        val quiz = observeQuiz(accountId, quizId).first().valueOrNull()
        val attempt = observeAttempts(accountId, quizId).first().valueOrNull()?.firstOrNull { it.id == kept.attemptId }
        // The quiz goes from this device soon after it is hidden.
        val end = attempt?.endsAt ?: attempt?.let { quiz?.endOf(it) } ?: kept.endsAt ?: return null
        val graceS = if (quiz == null) kept.graceSeconds ?: UNKNOWN_GRACE_S else quiz.gracePeriodSeconds ?: 0
        return end.plusSeconds(graceS + TAKEN_AFTER_END_S)
    }

    /** Without an end nobody would ever hear of answers whose quiz stays hidden. */
    private fun tellWaiting(accountId: AccountId, kept: KeptAnswers) {
        val words = kept.answers.filter { it.text != null }
        val waiting = words.filter { it.leftOut == LeftOut.No }
        val replaced = words.filter { it.leftOut == LeftOut.Untold }
        if (kept.isWaitingTold || (waiting.isEmpty() && replaced.isEmpty())) return
        found.update {
            it + EndedAttempt(
                accountId = accountId,
                attemptId = kept.attemptId,
                quizName = kept.quizName,
                missing = emptyList(),
                unsure = emptyList(),
                replaced = replaced.map { answer -> answer.told() },
                kept = replaced,
                waiting = waiting.map { answer -> answer.told() },
            )
        }
    }

    private fun isBefore(end: Instant?, seconds: Long) =
        end == null || elearningTime().isBefore(end.minusSeconds(seconds))

    private suspend fun tell(accountId: AccountId, kept: KeptAnswers, attempt: QuizAttempt?): Outcome {
        val questions = try {
            attempt?.let { loadReview(accountId, it.id).pages.flatMap { page -> page.questions } }
        } catch (e: CancellationException) {
            throw e
        } catch (e: IOException) {
            throw e
        } catch (_: Exception) {
            // The teacher may hide it.
            null
        }.orEmpty()
        // Without words they come from an older version, perhaps from attempts of long ago.
        val done = kept.answers.filter { it.text == null || it.leftOut == LeftOut.Told || it.isIn(questions) == true }
        dropKept(accountId, kept.attemptId, done)
        val left = kept.answers - done.toSet()
        found.update { all ->
            val others = all.filterNot { it.attemptId == kept.attemptId && it.accountId == accountId }
            if (left.isEmpty()) return@update others
            val (notSent, replaced) = left.partition { it.leftOut == LeftOut.No }
            val (missing, unsure) = notSent.partition { it.isIn(questions) == false }
            others + EndedAttempt(
                accountId = accountId,
                attemptId = kept.attemptId,
                quizName = kept.quizName,
                missing = missing.map { it.told() },
                unsure = unsure.map { it.told() },
                replaced = replaced.map { it.told() },
                kept = left,
            )
        }
        return Outcome.Done
    }

    private fun AttemptAnswer.told() = EndedAnswer(slot, number, text.orEmpty())

    private companion object {
        const val PAUSE_MS = 30_000L
        const val LONGEST_PAUSE_MS = 300_000L
        const val ASK_AT_MOST_MS = 10_000L
        const val ASK_BEFORE_END_S = 20L
        const val WORKED_ON_S = 600L

        /** The length a grace period has unless somebody changes it. */
        const val UNKNOWN_GRACE_S = 86_400L
        const val TAKEN_AFTER_END_S = 60L
    }
}
