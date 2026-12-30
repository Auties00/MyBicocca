package it.attendance100.mybicocca.domain.repository

import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.elearning.course.CourseId
import it.attendance100.mybicocca.domain.model.elearning.quiz.AttemptAnswer
import it.attendance100.mybicocca.domain.model.elearning.quiz.AttemptId
import it.attendance100.mybicocca.domain.model.elearning.quiz.AttemptPage
import it.attendance100.mybicocca.domain.model.elearning.quiz.AttemptReview
import it.attendance100.mybicocca.domain.model.elearning.quiz.AttemptState
import it.attendance100.mybicocca.domain.model.elearning.quiz.BestGrade
import it.attendance100.mybicocca.domain.model.elearning.quiz.KeptAnswers
import it.attendance100.mybicocca.domain.model.elearning.quiz.Quiz
import it.attendance100.mybicocca.domain.model.elearning.quiz.AttemptQuestion
import it.attendance100.mybicocca.domain.model.elearning.quiz.QuizAttempt
import it.attendance100.mybicocca.domain.model.elearning.quiz.QuizAttemptClosedException
import it.attendance100.mybicocca.domain.model.elearning.quiz.QuizId
import kotlinx.coroutines.flow.Flow
import java.time.Instant

/**
 * Contract for quizzes of e-learning courses, covering the whole attempt flow: starting,
 * loading pages, autosaving drafts, submitting and reviewing. Observe methods are hot flows
 * from the local cache, which is the single source of truth; refresh and attempt methods hit
 * the e-learning platform and throw on failure. All cached data is account-scoped.
 */
interface ElearningQuizRepository {
    /** Streams a course's cached quizzes. */
    fun observeForCourse(accountId: AccountId, courseId: CourseId): Flow<Loadable<List<Quiz>>>

    /** Streams one cached quiz; not-yet-loaded while absent from the cache. */
    fun observe(accountId: AccountId, quizId: QuizId): Flow<Loadable<Quiz>>

    /** Account-wide cached stream feeding the unified search index. */
    fun observeAllForAccount(accountId: AccountId): Flow<List<Quiz>>

    /** Streams the student's cached attempts at a quiz, newest first. */
    fun observeAttempts(accountId: AccountId, quizId: QuizId): Flow<Loadable<List<QuizAttempt>>>

    /** Streams the cached best grade for a quiz; the loaded value is null while none is cached. */
    fun observeBestGrade(accountId: AccountId, quizId: QuizId): Flow<Loadable<BestGrade?>>

    /** Streams the answers of an attempt that have not reached the platform yet, in slot order. */
    fun observeDraftAnswers(accountId: AccountId, attemptId: AttemptId): Flow<List<AttemptAnswer>>

    /** Streams the answers of all attempts that this device keeps, by attempt. */
    fun observeKeptAnswers(accountId: AccountId): Flow<List<KeptAnswers>>

    /**
     * Syncs a course's quizzes into the cache. Skipped while the cached data is fresher than
     * the staleness policy unless [force]d.
     */
    suspend fun refreshForCourse(accountId: AccountId, courseId: CourseId, force: Boolean = false)

    /** Syncs the student's attempts and best grade for a quiz into the cache. */
    suspend fun refreshAttempts(accountId: AccountId, quizId: QuizId)

    /**
     * Starts an attempt on the platform, caches it and returns its id; [force] requests a
     * brand-new attempt.
     */
    suspend fun startAttempt(accountId: AccountId, quizId: QuizId, force: Boolean = false): AttemptId

    /**
     * Loads one page of questions of an in-progress attempt, reconciling the cached attempt
     * state along the way.
     */
    suspend fun loadAttemptPage(accountId: AccountId, attemptId: AttemptId, page: Int): AttemptPage

    /** Loads every question of an in-progress attempt with the answers the platform has now. */
    suspend fun loadAttemptQuestions(accountId: AccountId, attemptId: AttemptId): List<AttemptQuestion>

    /**
     * Makes [unsent] the answers of an attempt that this device keeps, without sending them. Those
     * kept for the slots in [leftOut], which gave way to newer ones, stay, and [isTold] says whether
     * the student has seen that; any others have arrived or been taken back.
     */
    suspend fun keepDraft(
        accountId: AccountId,
        attemptId: AttemptId,
        unsent: List<AttemptAnswer>,
        leftOut: List<Int>,
        isTold: Boolean,
    )

    /**
     * Has this device leave the answers for [slots] alone from now on: the platform has newer ones
     * from elsewhere. The student hasn't been told yet; [keepDraft] says when they have.
     */
    suspend fun leaveOut(accountId: AccountId, attemptId: AttemptId, slots: List<Int>)

    /** The student knows that the answers of the attempt wait here, because its quiz is hidden. */
    suspend fun waitingTold(accountId: AccountId, attemptId: AttemptId)

    /** Drops [answers] from this device, but not one that has taken the place of one of them since. */
    suspend fun dropKept(accountId: AccountId, attemptId: AttemptId, answers: List<AttemptAnswer>)

    /**
     * Saves the given answers locally and to the platform's attempt autosave. The local write
     * happens first, so an interrupted attempt keeps its answers when the remote save fails, and
     * goes once the platform has them, unless a newer one has taken its place. The platform's clock
     * decides what this is: before the end of the time a save, after it the submission with these
     * answers in it. The state says which; when it is over the answers stay here, since the
     * platform may have found them too late.
     *
     * Throws [QuizAttemptClosedException] when the attempt is over, as [loadAttemptPage] and
     * [submitAttempt] do, and [QuizAttemptOutOfStepException] when it has moved on meanwhile.
     * [loadAttemptPage] throws [QuizAttemptOverdueException] when the attempt only waits to be submitted.
     */
    suspend fun saveDraft(accountId: AccountId, attemptId: AttemptId, answers: List<AttemptAnswer>): AttemptState

    /** The time on the platform, by its answers; this device's own until there was one. */
    fun elearningTime(): Instant

    /**
     * Submits the attempt for grading with the final answers ([timeUp] marks an expired time
     * limit). The state says how it ended: past the grace period the platform abandons the attempt
     * instead. The answers stay on this device, since the platform may have found them too late;
     * callers drop those that arrived with [keepDraft]. The cached attempt list is not refreshed
     * here; callers refresh attempts afterwards to surface the finished state and best grade.
     */
    suspend fun submitAttempt(
        accountId: AccountId,
        attemptId: AttemptId,
        answers: List<AttemptAnswer>,
        timeUp: Boolean = false,
    ): AttemptState

    /**
     * Loads the graded review of a finished attempt, reconciling the cached attempt state along
     * the way.
     */
    suspend fun loadReview(accountId: AccountId, attemptId: AttemptId): AttemptReview

    /** Drops every cached quiz, attempt, best grade and draft answer of the account. */
    suspend fun clearForAccount(accountId: AccountId)
}
