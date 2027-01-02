package it.attendance100.mybicocca.data.repository

import app.cash.turbine.test
import com.google.common.truth.Truth.assertThat
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import io.mockk.slot
import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.core.time.StalePolicy
import it.attendance100.mybicocca.data.auth.ElearningSession
import it.attendance100.mybicocca.data.auth.SessionManager
import it.attendance100.mybicocca.data.elearning.ElearningClock
import it.attendance100.mybicocca.data.local.elearning.quiz.QuizAttemptAnswerEntity
import it.attendance100.mybicocca.data.local.elearning.quiz.QuizAttemptEntity
import it.attendance100.mybicocca.data.local.elearning.quiz.QuizDao
import it.attendance100.mybicocca.data.local.elearning.quiz.QuizEntity
import it.attendance100.mybicocca.data.local.elearning.sync.ElearningSyncScope
import it.attendance100.mybicocca.data.local.elearning.sync.ElearningSyncStateDao
import it.attendance100.mybicocca.data.local.elearning.sync.ElearningSyncStateEntity
import it.attendance100.mybicocca.data.elearning.ElearningApi
import it.attendance100.mybicocca.data.remote.elearning.dto.MoodleKeyValue
import it.attendance100.mybicocca.data.remote.elearning.dto.MoodleProcessAttemptResponse
import it.attendance100.mybicocca.data.remote.elearning.dto.MoodleQuizzesResponse
import it.attendance100.mybicocca.data.remote.elearning.dto.MoodleUserAttemptsResponse
import it.attendance100.mybicocca.data.remote.elearning.dto.MoodleQuiz
import it.attendance100.mybicocca.data.remote.elearning.dto.MoodleTokenAuth
import it.attendance100.mybicocca.data.remote.elearning.exception.MoodleException
import it.attendance100.mybicocca.data.mapper.elearning.toEntity
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.elearning.course.CourseId
import it.attendance100.mybicocca.domain.model.elearning.quiz.AttemptAnswer
import it.attendance100.mybicocca.domain.model.elearning.quiz.AttemptId
import it.attendance100.mybicocca.domain.model.elearning.quiz.AttemptState
import it.attendance100.mybicocca.domain.model.elearning.quiz.QuizAttemptOutOfStepException
import it.attendance100.mybicocca.domain.model.elearning.quiz.QuizAttemptOverdueException
import it.attendance100.mybicocca.domain.model.elearning.quiz.QuizId
import it.attendance100.mybicocca.domain.model.elearning.quiz.QuizNotAccessibleException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.joinAll
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Test

/**
 * Behaviour coverage for the quiz repository: the TTL-gated, deduplicated course refresh, and the
 * draft/submit write ordering — draft answers land in Room before the remote autosave so leaving
 * never loses progress, and submitting clears them after the remote process call. Also covers the
 * flat name/value flattening of attempt answers.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class ElearningQuizRepositoryImplTest {

    private val accountId = AccountId("acc-1")
    private val courseId = CourseId(42)
    private val quizId = QuizId(100)
    private val attemptId = AttemptId(7000)
    private val lmsUserId = 7
    private val account = elearningRepoTestAccount(accountId, lmsUserId)
    private val token = "x".repeat(32)
    private val auth = MoodleTokenAuth(token)

    private val sessionManager = mockk<SessionManager>(relaxed = true)
    private val quizDao = mockk<QuizDao>(relaxed = true)
    private val syncStateDao = mockk<ElearningSyncStateDao>(relaxed = true)
    private val elearningApi = mockk<ElearningApi>(relaxed = true)
    private val stalePolicy = StalePolicy(defaultTtlMs = 60_000L)

    private fun newRepository(scope: CoroutineScope): ElearningQuizRepositoryImpl {
        every { sessionManager.activeAccount } returns MutableStateFlow(account)
        coEvery { sessionManager.elearning(any()) } returns ElearningSession(elearningApi, token)
        coEvery { syncStateDao.getState(any(), any(), any()) } returns null
        return ElearningQuizRepositoryImpl(sessionManager, quizDao, syncStateDao, stalePolicy, scope, ElearningClock())
    }

    @Test
    fun `observeForCourse maps rows to Loaded`() = runTest {
        val scope = CoroutineScope(SupervisorJob() + UnconfinedTestDispatcher(testScheduler))
        val repository = newRepository(scope)
        every { quizDao.observeForCourse(accountId.value, courseId.value) } returns flowOf(
            listOf(quizRow(1)),
        )

        repository.observeForCourse(accountId, courseId).test {
            val loaded = awaitItem() as Loadable.Loaded
            assertThat(loaded.value).hasSize(1)
            cancelAndIgnoreRemainingEvents()
        }
        scope.coroutineContext[Job]?.cancel()
    }

    @Test
    fun `observe maps null row to NotYetLoaded`() = runTest {
        val scope = CoroutineScope(SupervisorJob() + UnconfinedTestDispatcher(testScheduler))
        val repository = newRepository(scope)
        every { quizDao.observe(accountId.value, quizId.value) } returns flowOf(null)

        repository.observe(accountId, quizId).test {
            assertThat(awaitItem()).isEqualTo(Loadable.NotYetLoaded)
            cancelAndIgnoreRemainingEvents()
        }
        scope.coroutineContext[Job]?.cancel()
    }

    @Test
    fun `refreshForCourse writes quizzes through and stamps`() = runTest {
        val scope = CoroutineScope(SupervisorJob() + UnconfinedTestDispatcher(testScheduler))
        val repository = newRepository(scope)
        coEvery { elearningApi.moodle.quiz.getQuizzesByCourses(courseIds = listOf(courseId.value), auth = auth) } returns
            MoodleQuizzesResponse(
                quizzes = listOf(
                    MoodleQuiz(id = 100, course = courseId.value, courseModule = 9, name = "Quiz 1"),
                ),
            )

        repository.refreshForCourse(accountId, courseId, force = false)

        val rows = slot<List<QuizEntity>>()
        coVerify { quizDao.replaceForCourse(accountId.value, courseId.value, capture(rows)) }
        assertThat(rows.captured.first().quizId).isEqualTo(100)
        coVerify {
            syncStateDao.upsertState(match { it.scope == ElearningSyncScope.COURSE_QUIZZES })
        }
        scope.coroutineContext[Job]?.cancel()
    }

    @Test
    fun `refreshForCourse dedups concurrent callers`() = runTest {
        val scope = CoroutineScope(SupervisorJob() + UnconfinedTestDispatcher(testScheduler))
        val repository = newRepository(scope)
        val gate = CompletableDeferred<Unit>()
        coEvery { elearningApi.moodle.quiz.getQuizzesByCourses(courseIds = listOf(courseId.value), auth = auth) } coAnswers {
            gate.await()
            MoodleQuizzesResponse(quizzes = emptyList())
        }

        val first = launch { repository.refreshForCourse(accountId, courseId, force = false) }
        runCurrent()
        val second = launch { repository.refreshForCourse(accountId, courseId, force = false) }
        runCurrent()

        gate.complete(Unit)
        joinAll(first, second)

        coVerify(exactly = 1) { elearningApi.moodle.quiz.getQuizzesByCourses(courseIds = listOf(courseId.value), auth = auth) }
        scope.coroutineContext[Job]?.cancel()
    }

    @Test
    fun `refreshForCourse skips network while fresh and not forced`() = runTest {
        val scope = CoroutineScope(SupervisorJob() + UnconfinedTestDispatcher(testScheduler))
        val repository = newRepository(scope)
        coEvery {
            syncStateDao.getState(accountId.value, ElearningSyncScope.COURSE_QUIZZES, courseId.value.toLong())
        } returns ElearningSyncStateEntity(
            accountId = accountId.value,
            scope = ElearningSyncScope.COURSE_QUIZZES,
            scopeId = courseId.value.toLong(),
            lastRefreshedAtMs = System.currentTimeMillis(),
        )

        repository.refreshForCourse(accountId, courseId, force = false)

        coVerify(exactly = 0) { elearningApi.moodle.quiz.getQuizzesByCourses(any(), any()) }
        scope.coroutineContext[Job]?.cancel()
    }

    @Test
    fun `saveDraft keeps the answers on the device until E-Learning has them`() = runTest {
        val scope = CoroutineScope(SupervisorJob() + UnconfinedTestDispatcher(testScheduler))
        val repository = newRepository(scope)
        val answers = listOf(
            AttemptAnswer(slot = 1, fields = mapOf("q1:answer" to "Paris", "q1:sequencecheck" to "2")),
        )

        coEvery { elearningApi.moodle.quiz.processAttempt(any(), any(), any(), any(), any(), any()) } throws
            MoodleException(statusCode = 200, errorCode = "submissionoutofsequencefriendlymessage", errorMessage = "")
        val refused = runCatching { repository.saveDraft(accountId, attemptId, answers) }
        assertThat(refused.exceptionOrNull()).isInstanceOf(QuizAttemptOutOfStepException::class.java)
        coVerify(exactly = 0) { quizDao.deleteSent(any()) }

        coEvery { elearningApi.moodle.quiz.processAttempt(any(), any(), any(), any(), any(), any()) } returns
            MoodleProcessAttemptResponse(state = "overdue")
        coEvery { quizDao.quizOf(any(), any()) } returns 50
        every { quizDao.observe(any(), 50) } returns flowOf(quizRow(50).copy(timeCloseMs = 9_000))
        every { quizDao.observeAttempts(any(), 50) } returns flowOf(listOf(attemptRow))
        assertThat(repository.saveDraft(accountId, attemptId, answers)).isEqualTo(AttemptState.Overdue)
        // Only what was sent: a newer answer may be there by now.
        coVerify { quizDao.deleteSent(answers.map { it.toEntity(accountId, attemptId).copy(quizId = 50, quizName = "Quiz 50", endsAtMs = 9_000, graceS = 0) }) }
        coVerify(exactly = 0) { quizDao.deleteAnswers(any(), any()) }
        // Past the end this call would close the attempt without the answers.
        val quiz = elearningApi.moodle.quiz
        coVerify(exactly = 0) { quiz.saveAttempt(any(), any(), any(), any()) }

        val rows = mutableListOf<List<QuizAttemptAnswerEntity>>()
        coVerify { quizDao.upsertAnswers(capture(rows)) }
        assertThat(rows.last().first().attemptId).isEqualTo(attemptId.value)
        assertThat(rows.last().first().slot).isEqualTo(1)
        val items = mutableListOf<List<MoodleKeyValue>>()
        coVerify { elearningApi.moodle.quiz.processAttempt(attemptId.value, capture(items), false, false, emptyList(), auth) }
        assertThat(items.last().map { it.name }).containsExactly("q1:answer", "q1:sequencecheck")
        scope.coroutineContext[Job]?.cancel()
    }

    @Test
    fun `what becomes of a late attempt stays known when E-Learning stops saying it, and changes with its word`() = runTest {
        val scope = CoroutineScope(SupervisorJob() + UnconfinedTestDispatcher(testScheduler))
        val repository = newRepository(scope)
        val known = quizRow(50).copy(overdueHandling = "graceperiod", gracePeriodSeconds = 600)
        every { quizDao.observeForCourse(any(), any()) } returns flowOf(listOf(known))
        suspend fun stored(handling: String?): QuizEntity {
            coEvery { elearningApi.moodle.quiz.getQuizzesByCourses(any(), any()) } returns
                MoodleQuizzesResponse(quizzes = listOf(MoodleQuiz(id = 50, course = courseId.value, courseModule = 9, name = "Quiz 50", overdueHandling = handling)))
            val rows = mutableListOf<List<QuizEntity>>()
            repository.refreshForCourse(accountId, courseId, force = true)
            coVerify { quizDao.replaceForCourse(any(), any(), capture(rows)) }
            return rows.last().single()
        }
        assertThat(stored(null).overdueHandling).isEqualTo("graceperiod")
        assertThat(stored(null).gracePeriodSeconds).isEqualTo(600)
        assertThat(stored("autoabandon").overdueHandling).isEqualTo("autoabandon")
        assertThat(stored("autoabandon").gracePeriodSeconds).isNull()
        scope.coroutineContext[Job]?.cancel()
    }

    @Test
    fun `without answers a save sends none, and takes the state E-Learning gives the attempt`() = runTest {
        val scope = CoroutineScope(SupervisorJob() + UnconfinedTestDispatcher(testScheduler))
        val repository = newRepository(scope)
        val quiz = elearningApi.moodle.quiz
        for (state in listOf(AttemptState.InProgress, AttemptState.Overdue, AttemptState.Finished)) {
            coEvery { quiz.processAttempt(any(), any(), any(), any(), any(), any()) } returns MoodleProcessAttemptResponse(state = state.raw)
            assertThat(repository.saveDraft(accountId, attemptId, emptyList())).isEqualTo(state)
        }
        coVerify(exactly = 3) { quiz.processAttempt(attemptId.value, emptyList(), false, false, emptyList(), auth) }
        coVerify(exactly = 0) { quizDao.upsertAnswers(match { it.isNotEmpty() }) }
        coVerify(exactly = 0) { quizDao.deleteSent(match { it.isNotEmpty() }) }
        scope.coroutineContext[Job]?.cancel()
    }

    @Test
    fun `the end of an attempt is noted with its answers whenever the quiz or its attempts are loaded`() = runTest {
        val scope = CoroutineScope(SupervisorJob() + UnconfinedTestDispatcher(testScheduler))
        val repository = newRepository(scope)
        every { quizDao.observeAttempts(any(), quizId.value) } returns flowOf(listOf(attemptRow, attemptRow.copy(attemptId = 7001, endsAtMs = 5_000)))
        every { quizDao.observe(any(), quizId.value) } returns flowOf(null)
        coEvery { elearningApi.moodle.quiz.getUserAttempts(any(), any(), any(), any(), any()) } returns MoodleUserAttemptsResponse(attempts = emptyList())
        repository.refreshAttempts(accountId, quizId)
        // Without the quiz only what E-Learning says of the attempt itself is known.
        coVerify(exactly = 0) { quizDao.noteEnd(any(), 7000, any(), any()) }
        coVerify { quizDao.noteEnd(accountId.value, 7001, 5_000, null) }

        every { quizDao.observe(any(), quizId.value) } returns flowOf(quizRow(quizId.value).copy(timeCloseMs = 9_000, gracePeriodSeconds = 60))
        coEvery { elearningApi.moodle.quiz.getQuizzesByCourses(courseIds = listOf(courseId.value), auth = auth) } returns
            MoodleQuizzesResponse(quizzes = listOf(MoodleQuiz(id = quizId.value, course = courseId.value, courseModule = 9, name = "Quiz 1")))
        repository.refreshForCourse(accountId, courseId, force = true)
        coVerify { quizDao.noteEnd(accountId.value, 7000, 9_000, 60) }
        coVerify { quizDao.noteEnd(accountId.value, 7001, 5_000, 60) }
        scope.coroutineContext[Job]?.cancel()
    }

    @Test
    fun `an answer kept after its quiz was hidden still has the quiz's name, end and grace period`() = runTest {
        val scope = CoroutineScope(SupervisorJob() + UnconfinedTestDispatcher(testScheduler))
        val repository = newRepository(scope)
        val quiz = quizRow(50).copy(timeCloseMs = 9_000, gracePeriodSeconds = 60)
        val answers = listOf(AttemptAnswer(slot = 1, fields = mapOf("q1:answer" to "Paris")))
        coEvery { quizDao.quizOf(any(), any()) } returns 50
        every { quizDao.observeAttempts(any(), 50) } returns flowOf(listOf(attemptRow))
        every { quizDao.observeForCourse(any(), any()) } returns flowOf(listOf(quiz))
        every { quizDao.observeAnswers(any(), any()) } returns flowOf(emptyList())
        coEvery { elearningApi.moodle.quiz.getQuizzesByCourses(courseIds = listOf(courseId.value), auth = auth) } returns
            MoodleQuizzesResponse(quizzes = emptyList())
        // All that was typed before had arrived, so nothing kept here speaks of the quiz.
        repository.refreshForCourse(accountId, courseId, force = true)
        every { quizDao.observe(any(), 50) } returns flowOf(null)
        val kept = answers.first().toEntity(accountId, attemptId)
            .copy(quizId = 50, quizName = "Quiz 50", endsAtMs = 9_000, graceS = 60)

        repository.keepDraft(accountId, attemptId, answers, leftOut = emptyList(), isTold = false)
        coVerify(exactly = 1) { quizDao.replaceAnswers(accountId.value, attemptId.value, listOf(kept), any(), any()) }

        // Opened again since: only the answers kept before still say it.
        val later = newRepository(scope)
        every { quizDao.observeAnswers(any(), any()) } returns flowOf(listOf(kept.copy(slot = 2)))
        later.keepDraft(accountId, attemptId, answers, leftOut = emptyList(), isTold = false)
        coVerify(exactly = 2) { quizDao.replaceAnswers(accountId.value, attemptId.value, listOf(kept), any(), any()) }
        scope.coroutineContext[Job]?.cancel()
    }

    @Test
    fun `an attempt that only waits to be submitted is told apart from one that can't be loaded`() = runTest {
        val scope = CoroutineScope(SupervisorJob() + UnconfinedTestDispatcher(testScheduler))
        val repository = newRepository(scope)
        coEvery { elearningApi.moodle.quiz.getAttemptData(any(), any(), any(), any()) } throws
            MoodleException(statusCode = 200, errorCode = "stateoverdue", errorMessage = "")
        val refused = runCatching { repository.loadAttemptPage(accountId, attemptId, 0) }
        assertThat(refused.exceptionOrNull()).isInstanceOf(QuizAttemptOverdueException::class.java)
        scope.coroutineContext[Job]?.cancel()
    }

    @Test
    fun `a quiz that is hidden, gone or left is told apart from an ended sign-in or maintenance`() = runTest {
        val scope = CoroutineScope(SupervisorJob() + UnconfinedTestDispatcher(testScheduler))
        val repository = newRepository(scope)
        suspend fun refusedWith(code: String): Throwable? {
            coEvery { elearningApi.moodle.quiz.getUserAttempts(any(), any(), any(), any(), any()) } throws
                MoodleException(statusCode = 200, errorCode = code, errorMessage = "")
            return runCatching { repository.refreshAttempts(accountId, quizId) }.exceptionOrNull()
        }
        for (code in listOf("requireloginerror", "invalidrecord", "activityisscheduledfordeletion", "invalidmoduleid")) {
            assertThat(refusedWith(code)).isInstanceOf(QuizNotAccessibleException::class.java)
        }
        for (code in listOf("invalidtoken", "accessexception", "sitemaintenance", "forcepasswordchangenotice")) {
            assertThat(refusedWith(code)).isInstanceOf(MoodleException::class.java)
        }
        coVerify(exactly = 0) { quizDao.replaceAttempts(any(), any(), any()) }
        scope.coroutineContext[Job]?.cancel()
    }

    @Test
    fun `submitAttempt processes the flattened items and leaves the draft answers to its caller`() = runTest {
        val scope = CoroutineScope(SupervisorJob() + UnconfinedTestDispatcher(testScheduler))
        val repository = newRepository(scope)
        val answers = listOf(
            AttemptAnswer(slot = 1, fields = mapOf("q1:answer" to "A")),
            AttemptAnswer(slot = 2, fields = mapOf("q2:answer" to "B")),
        )

        coEvery { elearningApi.moodle.quiz.processAttempt(any(), any(), any(), any(), any(), any()) } returns
            MoodleProcessAttemptResponse(state = "abandoned")
        assertThat(repository.submitAttempt(accountId, attemptId, answers, timeUp = false)).isEqualTo(AttemptState.Abandoned)

        val items = slot<List<MoodleKeyValue>>()
        coVerify {
            elearningApi.moodle.quiz.processAttempt(attemptId.value, capture(items), true, false, emptyList(), auth)
        }
        assertThat(items.captured).hasSize(2)
        coVerify(exactly = 0) { quizDao.deleteAnswers(any(), any()) }
        coVerify(exactly = 0) { quizDao.deleteSent(any()) }
        scope.coroutineContext[Job]?.cancel()
    }

    @Test
    fun `observeDraftAnswers maps cached rows to domain`() = runTest {
        val scope = CoroutineScope(SupervisorJob() + UnconfinedTestDispatcher(testScheduler))
        val repository = newRepository(scope)
        every { quizDao.observeAnswers(accountId.value, attemptId.value) } returns flowOf(
            listOf(
                QuizAttemptAnswerEntity(
                    accountId = accountId.value,
                    attemptId = attemptId.value,
                    slot = 3,
                    fieldsJson = """{"q3:answer":"yes"}""",
                ),
            ),
        )

        repository.observeDraftAnswers(accountId, attemptId).test {
            val answers = awaitItem()
            assertThat(answers).hasSize(1)
            assertThat(answers.first().slot).isEqualTo(3)
            assertThat(answers.first().fields).containsEntry("q3:answer", "yes")
            cancelAndIgnoreRemainingEvents()
        }
        scope.coroutineContext[Job]?.cancel()
    }

    @Test
    fun `clearForAccount delegates to the DAO`() = runTest {
        val scope = CoroutineScope(SupervisorJob() + UnconfinedTestDispatcher(testScheduler))
        val repository = newRepository(scope)

        repository.clearForAccount(accountId)

        coVerify { quizDao.clearAllForAccount(accountId.value) }
        scope.coroutineContext[Job]?.cancel()
    }

    private val attemptRow = QuizAttemptEntity("acc-1", 7000, 50, 7, 1, "inprogress", null, null, null, null, null, false)

    private fun quizRow(id: Int) = QuizEntity(
        accountId = accountId.value,
        quizId = id,
        courseId = courseId.value,
        cmId = 9,
        name = "Quiz $id",
        intro = null,
        timeOpenMs = null,
        timeCloseMs = null,
        timeLimitSeconds = null,
        overdueHandling = null,
        gracePeriodSeconds = null,
        maxAttempts = null,
        passGrade = null,
        sumGrades = null,
        maxGrade = null,
        preferredBehaviour = null,
        reviewBeforeBitmask = null,
        reviewAfterBitmask = null,
    )
}
