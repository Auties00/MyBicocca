package it.attendance100.mybicocca.data.repository

import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.core.time.StalePolicy
import it.attendance100.mybicocca.data.auth.SessionManager
import it.attendance100.mybicocca.data.elearning.ElearningClock
import it.attendance100.mybicocca.data.local.elearning.quiz.QuizAttemptAnswerEntity
import it.attendance100.mybicocca.data.local.elearning.quiz.QuizDao
import it.attendance100.mybicocca.data.local.elearning.sync.ElearningSyncScope
import it.attendance100.mybicocca.data.local.elearning.sync.ElearningSyncStateDao
import it.attendance100.mybicocca.data.local.elearning.sync.ElearningSyncStateEntity
import it.attendance100.mybicocca.data.mapper.elearning.toDomain
import it.attendance100.mybicocca.data.mapper.elearning.toEntity
import it.attendance100.mybicocca.data.remote.elearning.dto.MoodleKeyValue
import it.attendance100.mybicocca.data.remote.elearning.dto.MoodleTokenAuth
import it.attendance100.mybicocca.data.remote.elearning.exception.MoodleException
import it.attendance100.mybicocca.di.ApplicationScope
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.elearning.course.CourseId
import it.attendance100.mybicocca.domain.model.elearning.quiz.AttemptAnswer
import it.attendance100.mybicocca.domain.model.elearning.quiz.AttemptId
import it.attendance100.mybicocca.domain.model.elearning.quiz.AttemptPage
import it.attendance100.mybicocca.domain.model.elearning.quiz.AttemptQuestion
import it.attendance100.mybicocca.domain.model.elearning.quiz.AttemptReview
import it.attendance100.mybicocca.domain.model.elearning.quiz.AttemptState
import it.attendance100.mybicocca.domain.model.elearning.quiz.BestGrade
import it.attendance100.mybicocca.domain.model.elearning.quiz.KeptAnswers
import it.attendance100.mybicocca.domain.model.elearning.quiz.LeftOut
import it.attendance100.mybicocca.domain.model.elearning.quiz.Quiz
import it.attendance100.mybicocca.domain.model.elearning.quiz.QuizAttempt
import it.attendance100.mybicocca.domain.model.elearning.quiz.QuizAttemptClosedException
import it.attendance100.mybicocca.domain.model.elearning.quiz.QuizAttemptOutOfStepException
import it.attendance100.mybicocca.domain.model.elearning.quiz.QuizAttemptOverdueException
import it.attendance100.mybicocca.domain.model.elearning.quiz.QuizId
import it.attendance100.mybicocca.domain.model.elearning.quiz.QuizNotAccessibleException
import it.attendance100.mybicocca.domain.model.elearning.quiz.endOf
import it.attendance100.mybicocca.domain.repository.ElearningQuizRepository
import java.time.Instant
import java.util.concurrent.ConcurrentHashMap
import javax.inject.Inject
import javax.inject.Singleton
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.firstOrNull
import kotlinx.coroutines.flow.flowOn
import kotlinx.coroutines.flow.map

/**
 * Room-backed quiz repository on top of Moodle's mod_quiz web services.
 *
 * Quiz lists come from mod_quiz_get_quizzes_by_courses, attempts from
 * mod_quiz_get_user_attempts plus a best-effort mod_quiz_get_user_best_grade, pages from
 * mod_quiz_get_attempt_data, autosaves from mod_quiz_save_attempt, submission from
 * mod_quiz_process_attempt and reviews from mod_quiz_get_attempt_review. Course refreshes are
 * deduplicated through an in-flight map so concurrent callers await a single network pass, and
 * are skipped while the per-course sync-state stamp is fresher than the staleness TTL unless
 * forced.
 *
 * Draft answers are written to Room before the remote autosave so leaving an attempt never
 * loses progress; they go once the autosave or the submission has arrived. Attempt payloads returned by the start, page and
 * review calls are upserted so the cached attempt state stays reconciled.
 */
@Singleton
class ElearningQuizRepositoryImpl @Inject constructor(
    private val sessionManager: SessionManager,
    private val quizDao: QuizDao,
    private val syncStateDao: ElearningSyncStateDao,
    private val stalePolicy: StalePolicy,
    @ApplicationScope private val scope: CoroutineScope,
    private val elearningClock: ElearningClock,
) : ElearningQuizRepository {

    private val courseRefreshInFlight = ConcurrentHashMap<RefreshKey, Deferred<Unit>>()

    /** Quizzes that went from the list while the app runs: an attempt at one can still be open. */
    private val hiddenSince = ConcurrentHashMap<Pair<AccountId, Int>, Quiz>()

    override fun observeForCourse(accountId: AccountId, courseId: CourseId): Flow<Loadable<List<Quiz>>> =
        quizDao.observeForCourse(accountId.value, courseId.value)
            .map { rows -> Loadable.Loaded(rows.map { it.toDomain() }) as Loadable<List<Quiz>> }
            .flowOn(Dispatchers.Default)

    override fun observe(accountId: AccountId, quizId: QuizId): Flow<Loadable<Quiz>> =
        quizDao.observe(accountId.value, quizId.value)
            .map { row -> if (row == null) Loadable.NotYetLoaded as Loadable<Quiz> else Loadable.Loaded(row.toDomain()) }
            .flowOn(Dispatchers.Default)

    override fun observeAllForAccount(accountId: AccountId): Flow<List<Quiz>> =
        quizDao.observeForAccount(accountId.value)
            .map { rows -> rows.map { it.toDomain() } }
            .flowOn(Dispatchers.Default)

    override fun observeAttempts(accountId: AccountId, quizId: QuizId): Flow<Loadable<List<QuizAttempt>>> =
        quizDao.observeAttempts(accountId.value, quizId.value)
            .map { rows -> Loadable.Loaded(rows.map { it.toDomain() }) as Loadable<List<QuizAttempt>> }
            .flowOn(Dispatchers.Default)

    override fun observeBestGrade(accountId: AccountId, quizId: QuizId): Flow<Loadable<BestGrade?>> =
        quizDao.observeBestGrade(accountId.value, quizId.value)
            .map { row -> Loadable.Loaded(row?.toDomain()) as Loadable<BestGrade?> }
            .flowOn(Dispatchers.Default)

    override fun observeDraftAnswers(accountId: AccountId, attemptId: AttemptId): Flow<List<AttemptAnswer>> =
        quizDao.observeAnswers(accountId.value, attemptId.value)
            .map { rows -> rows.map { it.toDomain() } }
            .flowOn(Dispatchers.Default)

    override fun observeKeptAnswers(accountId: AccountId): Flow<List<KeptAnswers>> =
        quizDao.observeAllAnswers(accountId.value)
            .map { rows ->
                rows.groupBy { it.attemptId }.map { (attemptId, answers) ->
                    KeptAnswers(
                        attemptId = AttemptId(attemptId),
                        quizId = answers.firstNotNullOfOrNull { it.quizId }?.let(::QuizId),
                        quizName = answers.firstNotNullOfOrNull { it.quizName },
                        answers = answers.map { it.toDomain() },
                        endsAt = answers.firstNotNullOfOrNull { it.endsAtMs }?.let(Instant::ofEpochMilli),
                        graceSeconds = answers.firstNotNullOfOrNull { it.graceS },
                        isWaitingTold = answers.all { it.waitingTold },
                    )
                }
            }
            .flowOn(Dispatchers.Default)

    override suspend fun refreshForCourse(accountId: AccountId, courseId: CourseId, force: Boolean) {
        val key = RefreshKey(accountId, courseId)
        val deferred = courseRefreshInFlight.computeIfAbsent(key) {
            scope.async(start = CoroutineStart.LAZY) {
                doRefreshForCourse(accountId, courseId, force)
            }.also { d -> d.invokeOnCompletion { courseRefreshInFlight.remove(key, d) } }
        }
        deferred.await()
    }

    private suspend fun doRefreshForCourse(accountId: AccountId, courseId: CourseId, force: Boolean) {
        if (!force && !isStale(accountId, ElearningSyncScope.COURSE_QUIZZES, courseId.value.toLong())) return
        val (api, token) = sessionManager.elearning(accountId)
        val response = api.moodle.quiz.getQuizzesByCourses(courseIds = listOf(courseId.value), auth = MoodleTokenAuth(token))
        val before = quizDao.observeForCourse(accountId.value, courseId.value).firstOrNull().orEmpty()
        val rows = response.quizzes.map { it.toEntity(accountId) }.map { row ->
            // Not said of a quiz that has closed, just when an attempt still open at it needs it.
            val known = before.firstOrNull { it.quizId == row.quizId }.takeIf { row.overdueHandling == null } ?: return@map row
            row.copy(overdueHandling = known.overdueHandling, gracePeriodSeconds = known.gracePeriodSeconds)
        }
        before
            .filter { old -> rows.none { it.quizId == old.quizId } }
            .forEach { hiddenSince[accountId to it.quizId] = it.toDomain() }
        quizDao.replaceForCourse(accountId.value, courseId.value, rows)
        rows.forEach { noteQuiz(accountId, it.quizId) }
        stamp(accountId, ElearningSyncScope.COURSE_QUIZZES, courseId.value.toLong())
    }

    override suspend fun refreshAttempts(accountId: AccountId, quizId: QuizId) {
        val (api, token) = sessionManager.elearning(accountId)
        val auth = MoodleTokenAuth(token)
        val attemptsResp = try {
            api.moodle.quiz.getUserAttempts(
                quizId = quizId.value,
                status = "all",
                includePreviews = false,
                auth = auth,
            )
        } catch (e: MoodleException) {
            throw if (e.errorCode in NOT_ACCESSIBLE) QuizNotAccessibleException(e) else e
        }
        val rows = attemptsResp.attempts.map { it.toEntity(accountId) }
        quizDao.replaceAttempts(accountId.value, quizId.value, rows)
        noteQuiz(accountId, quizId.value)
        runCatching {
            val best = api.moodle.quiz.getUserBestGrade(quizId.value, auth = auth)
            val quizMaxGrade = quizDao.observe(accountId.value, quizId.value).firstOrNull()?.maxGrade
            quizDao.upsertBestGrade(best.toEntity(accountId, quizId, quizMaxGrade))
        }
        stamp(accountId, ElearningSyncScope.QUIZ_ATTEMPTS, quizId.value.toLong())
    }

    override suspend fun startAttempt(accountId: AccountId, quizId: QuizId, force: Boolean): AttemptId {
        val (api, token) = sessionManager.elearning(accountId)
        val response = api.moodle.quiz.startAttempt(
            quizId = quizId.value,
            preflightData = emptyList(),
            forceNew = force,
            auth = MoodleTokenAuth(token),
        )
        val row = response.attempt.toEntity(accountId)
        quizDao.upsertAttempts(listOf(row))
        return AttemptId(response.attempt.id ?: error("The started attempt has no id"))
    }

    override suspend fun loadAttemptPage(
        accountId: AccountId,
        attemptId: AttemptId,
        page: Int,
    ): AttemptPage {
        val (api, token) = sessionManager.elearning(accountId)
        val resp = attemptCall {
            api.moodle.quiz.getAttemptData(attemptId.value, page, preflightData = emptyList(), auth = MoodleTokenAuth(token))
        }
        quizDao.upsertAttempts(listOf(resp.attempt.toEntity(accountId)))
        return resp.toDomain(attemptId, page)
    }

    override fun elearningTime(): Instant = elearningClock.now()

    override suspend fun keepDraft(
        accountId: AccountId,
        attemptId: AttemptId,
        unsent: List<AttemptAnswer>,
        leftOut: List<Int>,
        isTold: Boolean,
    ) = quizDao.replaceAnswers(
        accountId.value,
        attemptId.value,
        rowsOf(accountId, attemptId, unsent),
        leftOut,
        (if (isTold) LeftOut.Told else LeftOut.Untold).name,
    )

    override suspend fun leaveOut(accountId: AccountId, attemptId: AttemptId, slots: List<Int>) =
        quizDao.markLeftOut(accountId.value, attemptId.value, slots, LeftOut.Untold.name)

    override suspend fun waitingTold(accountId: AccountId, attemptId: AttemptId) =
        quizDao.markWaitingTold(accountId.value, attemptId.value)

    override suspend fun dropKept(accountId: AccountId, attemptId: AttemptId, answers: List<AttemptAnswer>) =
        quizDao.deleteSent(answers.map { it.toEntity(accountId, attemptId) })

    /** Notes with the answers kept here what their quiz says, which goes from this device once it is hidden. */
    private suspend fun noteQuiz(accountId: AccountId, quizId: Int) {
        quizDao.nameAnswers(accountId.value, quizId)
        val quiz = quizDao.observe(accountId.value, quizId).firstOrNull()?.toDomain()
        quizDao.observeAttempts(accountId.value, quizId).firstOrNull().orEmpty().map { it.toDomain() }.forEach { attempt ->
            if (quiz != null || attempt.endsAt != null) {
                quizDao.noteEnd(accountId.value, attempt.id.value, endOf(quiz, attempt), quiz?.graceS)
            }
        }
    }

    private fun endOf(quiz: Quiz?, attempt: QuizAttempt?): Long? =
        (attempt?.let { quiz?.endOf(it) } ?: attempt?.endsAt)?.toEpochMilli()

    private val Quiz.graceS: Long get() = gracePeriodSeconds ?: 0

    private suspend fun rowsOf(
        accountId: AccountId,
        attemptId: AttemptId,
        answers: List<AttemptAnswer>,
    ): List<QuizAttemptAnswerEntity> {
        if (answers.isEmpty()) return emptyList()
        val quizId = quizDao.quizOf(accountId.value, attemptId.value)
        val quiz = quizId?.let { quizDao.observe(accountId.value, it).firstOrNull()?.toDomain() ?: hiddenSince[accountId to it] }
        // The rows written here take the place of these, and with them of what they say of a hidden quiz.
        val before = quizDao.observeAnswers(accountId.value, attemptId.value).firstOrNull().orEmpty()
        val attempt = quizId?.let { quizDao.observeAttempts(accountId.value, it).firstOrNull() }
            ?.firstOrNull { it.attemptId == attemptId.value }?.toDomain()
        return answers.map {
            it.toEntity(accountId, attemptId)
                .copy(
                    quizId = quizId,
                    quizName = quiz?.name ?: before.firstNotNullOfOrNull { row -> row.quizName },
                    endsAtMs = endOf(quiz, attempt) ?: before.firstNotNullOfOrNull { row -> row.endsAtMs },
                    graceS = quiz?.graceS ?: before.firstNotNullOfOrNull { row -> row.graceS },
                )
        }
    }

    override suspend fun saveDraft(
        accountId: AccountId,
        attemptId: AttemptId,
        answers: List<AttemptAnswer>,
    ): AttemptState {
        val rows = rowsOf(accountId, attemptId, answers)
        quizDao.upsertAnswers(rows)
        val items = answers.toApiItems()
        val (api, token) = sessionManager.elearning(accountId)
        // Not save_attempt: once the time is up that closes the attempt without these answers.
        val answer = attemptCall {
            api.moodle.quiz.processAttempt(
                attemptId = attemptId.value,
                data = items,
                finishAttempt = false,
                timeUp = false,
                preflightData = emptyList(),
                auth = MoodleTokenAuth(token),
            )
        }
        val state = AttemptState.fromRaw(answer.state)
        if (state != AttemptState.Finished && state != AttemptState.Abandoned) quizDao.deleteSent(rows)
        return state
    }

    override suspend fun loadAttemptQuestions(accountId: AccountId, attemptId: AttemptId): List<AttemptQuestion> {
        val (api, token) = sessionManager.elearning(accountId)
        return attemptCall {
            api.moodle.quiz.getAttemptSummary(attemptId.value, preflightData = emptyList(), auth = MoodleTokenAuth(token))
        }.questions.map { it.toDomain(it.page) }
    }

    /**
     * Does not refresh the attempt list itself — the quiz id is not derivable from the attempt
     * id alone — so callers invoke refreshAttempts afterwards to surface the finished state and
     * new best grade.
     */
    override suspend fun submitAttempt(
        accountId: AccountId,
        attemptId: AttemptId,
        answers: List<AttemptAnswer>,
        timeUp: Boolean,
    ): AttemptState {
        val items = answers.toApiItems()
        val (api, token) = sessionManager.elearning(accountId)
        val answer = attemptCall {
            api.moodle.quiz.processAttempt(
                attemptId = attemptId.value,
                data = items,
                finishAttempt = true,
                timeUp = timeUp,
                preflightData = emptyList(),
                auth = MoodleTokenAuth(token),
            )
        }
        return AttemptState.fromRaw(answer.state)
    }

    override suspend fun loadReview(accountId: AccountId, attemptId: AttemptId): AttemptReview {
        val (api, token) = sessionManager.elearning(accountId)
        val resp = api.moodle.quiz.getAttemptReview(attemptId.value, auth = MoodleTokenAuth(token))
        quizDao.upsertAttempts(listOf(resp.attempt.toEntity(accountId)))
        return resp.toDomain(attemptId)
    }

    override suspend fun clearForAccount(accountId: AccountId) {
        quizDao.clearAllForAccount(accountId.value)
        hiddenSince.keys.removeAll { it.first == accountId }
    }

    private inline fun <T> attemptCall(call: () -> T): T = try {
        call()
    } catch (e: MoodleException) {
        throw when (e.errorCode) {
            "attemptalreadyclosed" -> QuizAttemptClosedException(e)
            "stateoverdue" -> QuizAttemptOverdueException(e)
            "submissionoutofsequencefriendlymessage" -> QuizAttemptOutOfStepException(e)
            else -> e
        }
    }

    /** Flattens the per-slot field maps into the flat name/value item list the wire expects. */
    private fun List<AttemptAnswer>.toApiItems(): List<MoodleKeyValue> =
        flatMap { answer ->
            answer.fields.map { (name, value) -> MoodleKeyValue(name = name, value = value) }
        }

    private suspend fun isStale(accountId: AccountId, scope: String, scopeId: Long): Boolean {
        val state = syncStateDao.getState(accountId.value, scope, scopeId) ?: return true
        return kotlin.time.Clock.System.now().toEpochMilliseconds() - state.lastRefreshedAtMs > stalePolicy.ttlFor(scope)
    }

    private suspend fun stamp(accountId: AccountId, scope: String, scopeId: Long) {
        syncStateDao.upsertState(
            ElearningSyncStateEntity(
                accountId = accountId.value,
                scope = scope,
                scopeId = scopeId,
                lastRefreshedAtMs = kotlin.time.Clock.System.now().toEpochMilliseconds(),
            )
        )
    }

    private data class RefreshKey(val accountId: AccountId, val courseId: CourseId)

    private companion object {
        /** Moodle's answers about a quiz that is hidden or deleted, or whose course the student has left. */
        val NOT_ACCESSIBLE = setOf("requireloginerror", "invalidrecord", "activityisscheduledfordeletion", "invalidmoduleid")
    }
}
