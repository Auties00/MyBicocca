package it.attendance100.mybicocca.data.repository

import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.core.time.StalePolicy
import it.attendance100.mybicocca.data.auth.SessionManager
import it.attendance100.mybicocca.data.elearning.ElearningClock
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
import it.attendance100.mybicocca.domain.model.elearning.quiz.Quiz
import it.attendance100.mybicocca.domain.model.elearning.quiz.QuizAttempt
import it.attendance100.mybicocca.domain.model.elearning.quiz.QuizAttemptClosedException
import it.attendance100.mybicocca.domain.model.elearning.quiz.QuizAttemptOutOfStepException
import it.attendance100.mybicocca.domain.model.elearning.quiz.QuizAttemptOverdueException
import it.attendance100.mybicocca.domain.model.elearning.quiz.QuizId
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
        val (api, token) = sessionManager.elearning()
        val response = api.moodle.quiz.getQuizzesByCourses(courseIds = listOf(courseId.value), auth = MoodleTokenAuth(token))
        val rows = response.quizzes.map { it.toEntity(accountId) }
        quizDao.replaceForCourse(accountId.value, courseId.value, rows)
        stamp(accountId, ElearningSyncScope.COURSE_QUIZZES, courseId.value.toLong())
    }

    override suspend fun refreshAttempts(accountId: AccountId, quizId: QuizId) {
        val (api, token) = sessionManager.elearning()
        val auth = MoodleTokenAuth(token)
        val attemptsResp = api.moodle.quiz.getUserAttempts(
            quizId = quizId.value,
            status = "all",
            includePreviews = false,
            auth = auth,
        )
        val rows = attemptsResp.attempts.map { it.toEntity(accountId) }
        quizDao.replaceAttempts(accountId.value, quizId.value, rows)
        runCatching {
            val best = api.moodle.quiz.getUserBestGrade(quizId.value, auth = auth)
            val quizMaxGrade = quizDao.observe(accountId.value, quizId.value).firstOrNull()?.maxGrade
            quizDao.upsertBestGrade(best.toEntity(accountId, quizId, quizMaxGrade))
        }
        stamp(accountId, ElearningSyncScope.QUIZ_ATTEMPTS, quizId.value.toLong())
    }

    override suspend fun startAttempt(accountId: AccountId, quizId: QuizId, force: Boolean): AttemptId {
        val (api, token) = sessionManager.elearning()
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
        val (api, token) = sessionManager.elearning()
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
    ) = quizDao.replaceAnswers(accountId.value, attemptId.value, unsent.map { it.toEntity(accountId, attemptId) }, leftOut)

    override suspend fun saveDraft(
        accountId: AccountId,
        attemptId: AttemptId,
        answers: List<AttemptAnswer>,
    ): AttemptState {
        val rows = answers.map { it.toEntity(accountId, attemptId) }
        quizDao.upsertAnswers(rows)
        val items = answers.toApiItems()
        val (api, token) = sessionManager.elearning()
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
        if (state == AttemptState.Finished || state == AttemptState.Abandoned) quizDao.deleteAnswers(accountId.value, attemptId.value)
        else quizDao.deleteSent(rows)
        return state
    }

    override suspend fun loadAttemptQuestions(accountId: AccountId, attemptId: AttemptId): List<AttemptQuestion> {
        val (api, token) = sessionManager.elearning()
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
        val (api, token) = sessionManager.elearning()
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
        quizDao.deleteAnswers(accountId.value, attemptId.value)
        return AttemptState.fromRaw(answer.state)
    }

    override suspend fun loadReview(accountId: AccountId, attemptId: AttemptId): AttemptReview {
        val (api, token) = sessionManager.elearning()
        val resp = api.moodle.quiz.getAttemptReview(attemptId.value, auth = MoodleTokenAuth(token))
        quizDao.upsertAttempts(listOf(resp.attempt.toEntity(accountId)))
        return resp.toDomain(attemptId)
    }

    override suspend fun clearForAccount(accountId: AccountId) {
        quizDao.clearAllForAccount(accountId.value)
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
}
