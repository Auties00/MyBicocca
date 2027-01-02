package it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail

import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.viewModelScope
import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import io.mockk.every
import io.mockk.mockk
import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.domain.model.account.Account
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.elearning.quiz.AttemptAnswer
import it.attendance100.mybicocca.domain.model.elearning.quiz.AttemptId
import it.attendance100.mybicocca.domain.model.elearning.quiz.AttemptPage
import it.attendance100.mybicocca.domain.model.elearning.quiz.AttemptQuestion
import it.attendance100.mybicocca.domain.model.elearning.quiz.AttemptReview
import it.attendance100.mybicocca.domain.model.elearning.quiz.AttemptState
import it.attendance100.mybicocca.domain.model.elearning.quiz.KeptAnswers
import it.attendance100.mybicocca.domain.model.elearning.quiz.LeftOut
import it.attendance100.mybicocca.domain.model.elearning.quiz.OverdueHandling
import it.attendance100.mybicocca.domain.model.elearning.quiz.Quiz
import it.attendance100.mybicocca.domain.model.elearning.quiz.QuizAttempt
import it.attendance100.mybicocca.domain.model.elearning.quiz.QuizAttemptClosedException
import it.attendance100.mybicocca.domain.model.elearning.quiz.QuizAttemptOutOfStepException
import it.attendance100.mybicocca.domain.model.elearning.quiz.QuizAttemptOverdueException
import it.attendance100.mybicocca.domain.model.elearning.quiz.QuizId
import it.attendance100.mybicocca.domain.model.elearning.quiz.QuizNotAccessibleException
import it.attendance100.mybicocca.domain.repository.ElearningQuizRepository
import it.attendance100.mybicocca.domain.usecase.elearning.quiz.ElearningTimeUseCase
import it.attendance100.mybicocca.domain.usecase.elearning.quiz.DropKeptAnswersUseCase
import it.attendance100.mybicocca.domain.usecase.elearning.quiz.KeepQuizDraftUseCase
import it.attendance100.mybicocca.domain.usecase.elearning.quiz.LeaveOutAnswersUseCase
import it.attendance100.mybicocca.domain.usecase.elearning.quiz.LoadAttemptPageUseCase
import it.attendance100.mybicocca.domain.usecase.elearning.quiz.LoadAttemptQuestionsUseCase
import it.attendance100.mybicocca.domain.usecase.elearning.quiz.LoadAttemptReviewUseCase
import it.attendance100.mybicocca.domain.usecase.elearning.quiz.ObserveDraftAnswersUseCase
import it.attendance100.mybicocca.domain.usecase.elearning.quiz.ObserveQuizAttemptsUseCase
import it.attendance100.mybicocca.domain.usecase.elearning.quiz.ObserveQuizBestGradeUseCase
import it.attendance100.mybicocca.domain.usecase.elearning.quiz.ObserveKeptAnswersUseCase
import it.attendance100.mybicocca.domain.usecase.elearning.quiz.ObserveQuizUseCase
import it.attendance100.mybicocca.domain.usecase.elearning.quiz.RefreshCourseQuizzesUseCase
import it.attendance100.mybicocca.domain.usecase.elearning.quiz.RefreshQuizAttemptsUseCase
import it.attendance100.mybicocca.domain.usecase.elearning.quiz.SaveQuizDraftUseCase
import it.attendance100.mybicocca.domain.usecase.elearning.quiz.StartQuizAttemptUseCase
import it.attendance100.mybicocca.domain.usecase.elearning.quiz.SubmitQuizAttemptUseCase
import it.attendance100.mybicocca.domain.usecase.elearning.quiz.WaitingAnswersToldUseCase
import it.attendance100.mybicocca.testing.MainDispatcherRule
import it.attendance100.mybicocca.ui.navigation.route.SheetRoute
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail.ext.LeftOutAnswer
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail.ext.parseQuestion
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail.state.AttemptUiState
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail.state.QuestionUiModel
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail.state.QuizDetailOneShotEvent
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runTest
import org.junit.Rule
import org.junit.Test
import org.junit.rules.Timeout
import java.io.IOException
import java.time.Instant
import kotlin.random.Random

/** What becomes of a student's answers when E-Learning fails, or the time runs out, during a quiz. */
class QuizOutageTest {

    @get:Rule
    val mainDispatcherRule = MainDispatcherRule()

    /** The last resort: a test that runs into it goes on beside the next ones. */
    @get:Rule
    val timeout: Timeout = Timeout.seconds(300)

    private val start: Instant = Instant.ofEpochSecond(1_800_000_000)
    private val id = AttemptId(7)
    private val quizId = QuizId(50)

    /**
     * One attempt with a question on each of two pages, by the rules of Moodle's public source
     * (mod/quiz, 4.5): asked about anything after the end, it closes the attempt with what it has;
     * only a submission's own answers still count, for a minute.
     */
    private inner class Moodle(
        var end: Instant? = null,
        val graceS: Long? = null,
        /** The end is the closing time of the quiz, not that of the attempt's own time. */
        val closes: Boolean = false,
        val handling: OverdueHandling = if (graceS != null) OverdueHandling.GracePeriod else OverdueHandling.AutoSubmit,
        private val rest: ElearningQuizRepository = mockk(relaxed = true),
    ) : ElearningQuizRepository by rest {
        var now = start
        var isDown = false

        /** How far the app's idea of E-Learning's time is ahead of it. */
        var appAheadS = 0L

        /** How long a request travels, and its answer back, in milliseconds. */
        var takesMs = 0L

        /** How long this device takes to write something down, in milliseconds. */
        var writesMs = 0L

        /** The attempt that is open; the next one has the same questions, unanswered. */
        var current = id

        /** Whether a request is on its way, or its answer. */
        var isAsked = false

        private suspend fun <T> reach(answer: () -> T): T = try {
            isAsked = true
            delay(takesMs)
            answer().also { delay(takesMs) }
        } finally {
            isAsked = false
        }
        var losesNextReply = false

        /** What happens as soon as E-Learning has taken a step. */
        var afterStep = {}

        /** A question that doesn't get through the next time. */
        var losesNext: String? = null
        var state = AttemptState.InProgress

        /** The attempt's state in this device's list, where that is older than E-Learning's. */
        var listed: AttemptState? = null
        var finishedAt: Instant? = null
        val answers = mutableMapOf(1 to "", 2 to "")
        private val sequence = mutableMapOf(1 to 1, 2 to 1)

        /** What was asked about the attempt, and with how many answers. */
        val asked = mutableListOf<String>()
        val kept = MutableStateFlow<List<AttemptAnswer>>(emptyList())

        /** The answers that E-Learning's web page has saved on its own, with what was there before. */
        val autosaved = mutableMapOf<Int, Pair<String, Instant>>()

        /** Whether the teacher keeps the review from the student. */
        var hidesReview = false

        /** Whether E-Learning keeps to itself what becomes of a late attempt. */
        var keepsSettings = false

        var hidesOthers = false

        /** Whether this device has lost the quiz and its attempts, as after the next look at the course. */
        var isForgotten = false

        /** Whether the list says when the attempt ends. */
        var listsEnd = false
        var listIsDown = false

        /** Whether the student knows of answers that wait for a hidden quiz. */
        var isWaitingTold = false

        /** Whether the teacher keeps the whole quiz from the student. */
        var hidesQuiz = false

        /** Whether both questions stand on one page. */
        var onOnePage = false
        var turns = AttemptTurns()
        var listRefreshed = {}

        fun answeredElsewhere(slot: Int, text: String) {
            autosaved -= slot
            answers[slot] = text
            sequence[slot] = sequence.getValue(slot) + 1
        }

        /** What E-Learning's web page saves by itself: the number stays, and the next real save drops it. */
        fun autosavedElsewhere(slot: Int, text: String) {
            autosaved[slot] = (autosaved[slot]?.first ?: answers.getValue(slot)) to now
            answers[slot] = text
        }

        var tried = 0

        private fun ask(what: String) {
            // A wrong comparison can ask without end, in a time that never passes.
            if (++tried > ENOUGH) throw AssertionError("asked $tried times about one attempt")
            if (isDown || what == losesNext) {
                losesNext = null
                throw IOException("no answer")
            }
            asked += what
        }

        /** The summary still answers about an attempt that only waits to be submitted; its pages don't. */
        private fun look(what: String) {
            ask(what)
            val end = end
            // One step at a time, like handle_if_time_expired().
            if (state == AttemptState.InProgress && end != null && now >= end) {
                state = when (handling) {
                    OverdueHandling.AutoSubmit -> AttemptState.Finished
                    OverdueHandling.GracePeriod -> AttemptState.Overdue
                    OverdueHandling.AutoAbandon -> AttemptState.Abandoned
                }
                if (state == AttemptState.Finished) finishedAt = now
            } else if (state == AttemptState.Overdue && now >= end!!.plusSeconds(graceS!!)) {
                state = AttemptState.Abandoned
            }
            if (closes && end != null && now > end.plusSeconds(graceS ?: 0)) throw IllegalStateException("attempterror")
            if (state == AttemptState.Overdue && what == "summary") return
            if (state == AttemptState.Overdue) throw QuizAttemptOverdueException(IOException("stateoverdue"))
            if (state != AttemptState.InProgress) throw QuizAttemptClosedException(IOException("closed"))
        }

        private fun question(slot: Int) = AttemptQuestion(
            slot = slot, type = "shortanswer", pageIndex = if (onOnePage) 0 else slot - 1,
            html = """<div class="formulation"><input type="hidden" name="q$slot:sequencecheck" value="${sequence[slot]}">""" +
                """<div class="qtext">?</div><input type="text" name="q$slot:answer" value="${answers[slot]}"></div>""",
            state = "todo", mark = null, maxMark = 1.0, flagged = false, sequenceCheck = "${sequence[slot]}",
            number = "$slot", lastActionAt = autosaved[slot]?.second ?: start, isAutosaved = slot in autosaved,
        )

        private fun take(given: List<AttemptAnswer>) {
            if (given.any { it.fields["q${it.slot}:sequencecheck"] != "${sequence[it.slot]}" }) {
                throw QuizAttemptOutOfStepException(IOException("out of sequence"))
            }
            given.forEach {
                val text = it.fields.getValue("q${it.slot}:answer").trim()
                val before = autosaved.remove(it.slot)?.first
                if (before != null) answers[it.slot] = before
                if (answers[it.slot] != text) answeredElsewhere(it.slot, text)
            }
        }

        private fun process(given: List<AttemptAnswer>, submit: Boolean): AttemptState {
            ask("${if (submit) "submit" else "process"} ${given.size}")
            if (state == AttemptState.Finished || state == AttemptState.Abandoned) throw QuizAttemptClosedException(IOException("closed"))
            val end = end
            val nearlyOver = end != null && now > end.minusSeconds(2)
            val tooLate = end != null && now > end.plusSeconds(60)
            if (end != null && graceS != null && now > end.plusSeconds(graceS + 60)) {
                state = AttemptState.Abandoned
                return state
            }
            if (submit || (nearlyOver && graceS == null)) {
                if (!tooLate) take(given)
                state = AttemptState.Finished
                finishedAt = if (tooLate && graceS == null) end else now
            } else {
                if (!tooLate) take(given)
                if (nearlyOver) state = AttemptState.Overdue
            }
            afterStep()
            if (losesNextReply) {
                losesNextReply = false
                throw IOException("the answer got lost")
            }
            return state
        }

        override fun elearningTime(): Instant = now.plusSeconds(appAheadS)
        override suspend fun startAttempt(accountId: AccountId, quizId: QuizId, force: Boolean): AttemptId {
            look("start")
            return current
        }
        override fun observeDraftAnswers(accountId: AccountId, attemptId: AttemptId): Flow<List<AttemptAnswer>> = kept

        override suspend fun loadAttemptPage(accountId: AccountId, attemptId: AttemptId, page: Int): AttemptPage = reach {
            look("page")
            AttemptPage(attemptId, page, (page + 1).takeIf { it < 2 }, listOf(question(page + 1)), endsAt = end)
        }

        override suspend fun loadAttemptQuestions(accountId: AccountId, attemptId: AttemptId): List<AttemptQuestion> = reach {
            look("summary")
            listOf(question(1), question(2))
        }

        override suspend fun saveDraft(accountId: AccountId, attemptId: AttemptId, answers: List<AttemptAnswer>): AttemptState {
            delay(writesMs)
            kept.value = kept.value.filterNot { old -> answers.any { it.slot == old.slot } } + answers
            return reach { process(answers, submit = false) }.also { state ->
                delay(writesMs)
                if (state == AttemptState.InProgress || state == AttemptState.Overdue) forget(answers)
            }
        }

        override suspend fun keepDraft(
            accountId: AccountId,
            attemptId: AttemptId,
            unsent: List<AttemptAnswer>,
            leftOut: List<Int>,
            isTold: Boolean,
        ) {
            delay(writesMs)
            kept.value = kept.value.filter { old -> old.slot in leftOut && unsent.none { it.slot == old.slot } }
                .map { if (it.leftOut == LeftOut.Told) it else it.copy(leftOut = if (isTold) LeftOut.Told else LeftOut.Untold) } + unsent
        }

        private fun forget(answers: List<AttemptAnswer>) {
            kept.value = kept.value.filterNot { old -> answers.any { it.slot == old.slot && it.fields == old.fields } }
        }

        override suspend fun leaveOut(accountId: AccountId, attemptId: AttemptId, slots: List<Int>) {
            kept.value = kept.value.map { if (it.slot in slots && it.leftOut == LeftOut.No) it.copy(leftOut = LeftOut.Untold) else it }
        }

        override suspend fun dropKept(accountId: AccountId, attemptId: AttemptId, answers: List<AttemptAnswer>) = forget(answers)

        override suspend fun waitingTold(accountId: AccountId, attemptId: AttemptId) {
            isWaitingTold = true
        }

        /** What this device keeps of other attempts. */
        val others = MutableStateFlow<List<KeptAnswers>>(emptyList())

        override fun observeKeptAnswers(accountId: AccountId): Flow<List<KeptAnswers>> = combine(kept, others) { answers, others ->
            (if (answers.isEmpty()) emptyList() else 
                listOf(KeptAnswers(current, quizId, "Quiz", answers, end, end?.let { graceS ?: 0 }, isWaitingTold))) + others
        }

        override suspend fun submitAttempt(accountId: AccountId, attemptId: AttemptId, answers: List<AttemptAnswer>, timeUp: Boolean): AttemptState =
            reach { process(answers, submit = true) }

        override suspend fun loadReview(accountId: AccountId, attemptId: AttemptId): AttemptReview {
            if (isDown) throw IOException("no answer")
            if (hidesReview) throw IllegalStateException("noreview")
            return AttemptReview(attemptId, listOf(AttemptPage(attemptId, 0, null, listOf(question(1), question(2)))), null, null, null, null)
        }

        override suspend fun refreshAttempts(accountId: AccountId, quizId: QuizId) {
            listRefreshed()
            if (isDown || listIsDown) throw IOException("no answer")
            if (if (quizId == this@QuizOutageTest.quizId) hidesQuiz else hidesOthers) throw QuizNotAccessibleException(IllegalStateException("requireloginerror"))
            listed = null
        }

        override fun observe(accountId: AccountId, quizId: QuizId): Flow<Loadable<Quiz>> =
            flowOf(if (isForgotten) Loadable.NotYetLoaded else Loadable.Loaded(mockk<Quiz>(relaxed = true) {
                every { timeLimitSeconds } returns null
                every { timeClose } returns end
                every { overdueHandling } returns handling.takeUnless { keepsSettings }
                every { gracePeriodSeconds } returns graceS.takeUnless { keepsSettings }
            }))

        override fun observeAttempts(accountId: AccountId, quizId: QuizId): Flow<Loadable<List<QuizAttempt>>> =
            flowOf(
                Loadable.Loaded(
                    if (isForgotten && !listsEnd) emptyList()
                    else listOf(QuizAttempt(current, quizId, 1, 1, listed ?: state, null, start, finishedAt, null, null, false, end.takeIf { listsEnd })),
                ),
            )
    }

    /** The app started anew, with nothing of the one before but what is kept on this device. */
    private fun Moodle.open(isDrawn: Boolean = true): QuizDetailViewModel {
        turns = AttemptTurns()
        return page(isDrawn)
    }

    private val pages = mutableListOf<QuizDetailViewModel>()

    /**
     * Closes the pages when a check fails: one left open keeps trying to save, and as nothing else
     * waits by then the test's time runs ahead without end, so that it would hang instead of failing.
     */
    private fun quizTest(body: suspend TestScope.() -> Unit) = runTest(mainDispatcherRule.dispatcher) {
        try {
            body()
        } catch (e: Throwable) {
            pages.forEach { it.viewModelScope.cancel() }
            throw e
        } finally {
            pages.clear()
        }
    }

    private fun Moodle.page(isDrawn: Boolean = true) = QuizDetailViewModel(
        key = SheetRoute.QuizDetail(quizId = quizId.value, courseId = 3),
        savedState = SavedStateHandle(),
        observeActiveAccount = mockk {
            every { this@mockk.invoke() } returns
                MutableStateFlow<Account?>(mockk(relaxed = true) { every { id } returns AccountId("acc-1") })
        },
        observeQuiz = ObserveQuizUseCase(this),
        observeAttempts = ObserveQuizAttemptsUseCase(this),
        observeBestGrade = ObserveQuizBestGradeUseCase(this),
        refreshAttempts = RefreshQuizAttemptsUseCase(this),
        refreshQuizzes = RefreshCourseQuizzesUseCase(this),
        startAttempt = StartQuizAttemptUseCase(this),
        loadAttemptPage = LoadAttemptPageUseCase(this),
        saveDraft = SaveQuizDraftUseCase(this),
        keepDraft = KeepQuizDraftUseCase(this),
        observeDraftAnswers = ObserveDraftAnswersUseCase(this),
        loadAttemptQuestions = LoadAttemptQuestionsUseCase(this),
        elearningTime = ElearningTimeUseCase(this),
        submitAttempt = SubmitQuizAttemptUseCase(this),
        loadReview = LoadAttemptReviewUseCase(this),
        dropKept = DropKeptAnswersUseCase(this),
        leaveOut = LeaveOutAnswersUseCase(this),
        turns = turns,
    ).apply {
        pages += this
        if (isDrawn) onScreen(true)
    }

    private val QuizDetailViewModel.attempt get() = attemptUi.value as AttemptUiState.InProgress

    /** What the student sees in the question on this page, as the page shows it. */
    private val QuizDetailViewModel.shown: String
        get() = attempt.page.questions.single().let { question ->
            attempt.answers.firstOrNull { it.slot == question.slot }?.fields?.get("q${question.slot}:answer")
                ?: Regex("""answer" value="([^"]*)"""").find(question.html)!!.groupValues[1]
        }

    /** Types [text] into the question on this page. */
    private fun QuizDetailViewModel.type(text: String) {
        val question = attempt.page.questions.single()
        setAnswer(question.slot, question.parseQuestion().model.baseFields + ("q${question.slot}:answer" to text))
    }

    /** What this device keeps of an ended attempt, for WaitingAnswers to tell. */
    private val Moodle.stayed: List<String?>
        get() = kept.value.filter { it.leftOut == LeftOut.No }.map { it.fields["q${it.slot}:answer"] }

    private suspend fun QuizDetailViewModel.told(): QuizDetailOneShotEvent =
        oneShotEvents.first { it !is QuizDetailOneShotEvent.AttemptStarted && it !is QuizDetailOneShotEvent.RefreshFailed }

    private fun during(moodle: Moodle, block: suspend TestScope.(QuizDetailViewModel) -> Unit) =
        quizTest {
            val vm = moodle.open()
            vm.onStartAttempt()
            block(vm)
            vm.closeAttempt()
        }

    private fun TestScope.wait(moodle: Moodle, seconds: Long) = repeat(seconds.toInt()) {
        moodle.now = moodle.now.plusSeconds(1)
        testScheduler.advanceTimeBy(1_000)
        testScheduler.runCurrent()
    }

    // During the attempt

    @Test
    fun `turning the page during an outage keeps the attempt, its page and its answers`() {
        val moodle = Moodle()
        during(moodle) { vm ->
            vm.type("one")
            moodle.isDown = true
            vm.loadPage(1)
            assertThat(vm.attempt.page.pageIndex).isEqualTo(0)
            assertThat(vm.shown).isEqualTo("one")
            assertThat(vm.attempt.unsaved).isTrue()
            assertThat(vm.attempt.turning).isFalse()

            moodle.isDown = false
            wait(moodle, 16)
            assertThat(vm.attempt.unsaved).isFalse()
            assertThat(moodle.answers).containsEntry(1, "one")
            vm.loadPage(1)
            vm.type("two")
            vm.loadPage(0)
            assertThat(vm.shown).isEqualTo("one")
            assertThat(moodle.answers).containsExactly(1, "one", 2, "two")
        }
    }

    @Test
    fun `an answer reaches E-Learning within a minute without turning the page`() {
        val moodle = Moodle()
        during(moodle) { vm ->
            vm.type("one")
            wait(moodle, 61)
            assertThat(moodle.answers).containsEntry(1, "one")
            assertThat(vm.shown).isEqualTo("one")
        }
    }

    @Test
    fun `it is tried again one at a time, and only while the attempt is on the screen`() {
        val moodle = Moodle()
        during(moodle) { vm ->
            vm.type("one")
            moodle.isDown = true
            repeat(3) { vm.onSaveDraft() }
            moodle.tried = 0
            wait(moodle, 46)
            assertThat(moodle.tried).isEqualTo(3)

            vm.onScreen(false)
            moodle.tried = 0
            wait(moodle, 300)
            assertThat(moodle.tried).isAtMost(1)
            moodle.isDown = false
            vm.onScreen(true)
            wait(moodle, 1)
            assertThat(moodle.answers).containsEntry(1, "one")
        }
    }

    @Test
    fun `an answer goes when the app leaves the screen`() {
        val moodle = Moodle()
        during(moodle) { vm ->
            vm.type("one")
            vm.onScreen(false)
            assertThat(moodle.answers).containsEntry(1, "one")
        }
    }

    @Test
    fun `a save whose answer got lost doesn't get in the way of the next one`() {
        val moodle = Moodle()
        during(moodle) { vm ->
            vm.type("one")
            moodle.losesNextReply = true
            vm.onSaveDraft()
            assertThat(vm.attempt.unsaved).isTrue()
            vm.type("one, changed")
            wait(moodle, 16)
            assertThat(vm.attempt.unsaved).isFalse()
            assertThat(vm.attempt.leftOut).isEmpty()
            assertThat(moodle.answers).containsEntry(1, "one, changed")
        }
    }

    /** An answer that arrived just before the end without a word about it, and was changed since. */
    private suspend fun TestScope.changedAfterLostReply(moodle: Moodle, vm: QuizDetailViewModel) {
        wait(moodle, 85)
        vm.type("one")
        moodle.losesNextReply = true
        vm.onSaveDraft()
        assertThat(moodle.answers).containsEntry(1, "one")
        wait(moodle, 10)
        vm.type("one, changed")
        moodle.asked.clear()
    }

    @Test
    fun `an answer changed after a save whose answer got lost counts, however the attempt ends`() {
        for (isSubmitted in listOf(false, true)) {
            val moodle = Moodle(end = start.plusSeconds(100))
            during(moodle) { vm ->
                changedAfterLostReply(moodle, vm)
                if (isSubmitted) vm.onSubmit() else {
                    wait(moodle, 5)
                    vm.onTimeUp()
                }
                assertThat(moodle.asked.filterNot { it.startsWith("submit") || it.startsWith("process") }).isEmpty()
                assertThat(moodle.answers).containsEntry(1, "one, changed")
                assertThat(moodle.state).isEqualTo(AttemptState.Finished)
                assertThat(moodle.kept.value).isEmpty()
            }
        }
    }

    @Test
    fun `it counts also when the app is opened again after the end`() {
        // Without a grace period the attempt ends with it; within a short one it waits to be submitted.
        for (graceS in listOf(null, 100L)) quizTest {
            val moodle = Moodle(end = start.plusSeconds(100), graceS = graceS)
            val before = moodle.open()
            before.onStartAttempt()
            changedAfterLostReply(moodle, before)
            moodle.isDown = true
            before.onSaveDraft()
            before.closeAttempt()
            wait(moodle, 25)
            moodle.isDown = false
            if (graceS != null) moodle.state = AttemptState.Overdue

            val vm = moodle.open()
            if (graceS == null) vm.resumeAttempt(id) else vm.submitOverdue(id)
            // Only within a grace period a question doesn't end the attempt.
            val looks = if (graceS == null) emptyList() else listOf("summary")
            assertThat(moodle.asked.filterNot { it.startsWith("submit") || it.startsWith("process") }).isEqualTo(looks)
            assertThat(moodle.answers).containsEntry(1, "one, changed")
            assertThat(moodle.state).isEqualTo(AttemptState.Finished)
            assertThat(moodle.kept.value).isEmpty()
        }
    }

    @Test
    fun `an answer that went before the end and got lost doesn't replace the web's`() {
        val moodle = Moodle(end = start.plusSeconds(100))
        during(moodle) { vm ->
            wait(moodle, 85)
            vm.type("one")
            moodle.losesNext = "process 1"
            vm.onSaveDraft()
            moodle.answeredElsewhere(1, "web")
            wait(moodle, 12)
            assertThat(moodle.answers).containsEntry(1, "web")
            wait(moodle, 3)
            vm.onTimeUp()
            assertThat(moodle.answers).containsEntry(1, "web")
            assertThat(moodle.kept.value.map { it.fields["q1:answer"] }).containsExactly("one")
        }
    }

    @Test
    fun `a blank at the end of an answer isn't somebody else's answer`() {
        val moodle = Moodle()
        during(moodle) { vm ->
            vm.type("one ")
            moodle.losesNextReply = true
            vm.onSaveDraft()
            wait(moodle, 16)
            assertThat(vm.attempt.leftOut).isEmpty()
            assertThat(vm.attempt.unsaved).isFalse()
            // Still there for the student to type on from.
            assertThat(vm.shown).isEqualTo("one ")

            vm.type("one b")
            moodle.losesNextReply = true
            vm.onSaveDraft()
            vm.type("one b ")
            vm.onSaveDraft()
            assertThat(vm.attempt.leftOut).isEmpty()
            assertThat(moodle.answers).containsEntry(1, "one b")
        }
    }

    @Test
    fun `a longer text is read as E-Learning has it, with its last empty line`() {
        val question = AttemptQuestion(
            slot = 1, type = "essay", pageIndex = 0,
            html = "<div class=\"formulation\"><div class=\"qtext\">?</div><textarea name=\"q1:answer\">one\n  two\n</textarea></div>",
            state = "todo", mark = null, maxMark = 1.0, flagged = false, sequenceCheck = "1",
        )
        val essay = question.parseQuestion().model as QuestionUiModel.Essay
        assertThat(essay.initialValue).isEqualTo("one\n  two\n")
    }

    @Test
    fun `an answer typed while a slow save is on its way goes within a minute too`() {
        val moodle = Moodle()
        during(moodle) { vm ->
            vm.type("one")
            wait(moodle, 59)
            moodle.takesMs = 5_000
            wait(moodle, 3)
            vm.type("one, better")
            wait(moodle, 80)
            assertThat(moodle.answers).containsEntry(1, "one, better")
        }
    }

    @Test
    fun `the next attempt's answers go within a minute, whatever was typed in the one before`() {
        val moodle = Moodle()
        during(moodle) { vm ->
            vm.type("one")
            wait(moodle, 10)
            vm.onSaveDraft()
            vm.closeAttempt()
            moodle.current = AttemptId(8)
            moodle.answers[1] = ""
            vm.onStartAttempt()
            vm.type("another")
            wait(moodle, 61)
            assertThat(moodle.answers).containsEntry(1, "another")
        }
    }

    @Test
    fun `the next attempt is tried again after an outage, even right after one that was too`() {
        val moodle = Moodle()
        during(moodle) { vm ->
            vm.type("one")
            moodle.isDown = true
            vm.onSaveDraft()
            vm.closeAttempt()
            moodle.isDown = false
            moodle.current = AttemptId(8)
            moodle.answers[1] = ""
            vm.onStartAttempt()
            vm.type("another")
            moodle.isDown = true
            vm.onSaveDraft()
            wait(moodle, 1)
            moodle.isDown = false
            wait(moodle, 20)
            assertThat(moodle.answers).containsEntry(1, "another")
        }
    }

    // Leaving it on a slow line

    /** What the page does when the student goes back to the quiz. */
    private fun QuizDetailViewModel.leave() {
        onScreen(false)
        onSaveDraft()
        closeAttempt()
    }

    /** "one" on its way on a slow line, with something better typed since. */
    private fun TestScope.betterWhileSaving(moodle: Moodle): QuizDetailViewModel {
        val vm = moodle.open()
        vm.onStartAttempt()
        vm.type("one")
        moodle.writesMs = 1
        moodle.takesMs = 30_000
        wait(moodle, 61)
        vm.type("one, better")
        return vm
    }

    @Test
    fun `what was typed last is kept when the app ends while an earlier save hangs`() =
        quizTest {
            val moodle = Moodle()
            val vm = betterWhileSaving(moodle)
            vm.leave()
            wait(moodle, 3)
            vm.viewModelScope.cancel()
            assertThat(moodle.kept.value.single().fields).containsEntry("q1:answer", "one, better")

            moodle.takesMs = 0
            val again = moodle.open()
            again.resumeAttempt(id)
            wait(moodle, 1)
            assertThat(again.shown).isEqualTo("one, better")
            assertThat(again.attempt.leftOut).isEmpty()
            assertThat(moodle.answers).containsEntry(1, "one, better")
            again.closeAttempt()
        }

    @Test
    fun `what was typed last still goes after leaving, behind the save that hung`() =
        quizTest {
            val moodle = Moodle()
            betterWhileSaving(moodle).leave()
            wait(moodle, 300)
            assertThat(moodle.answers).containsEntry(1, "one, better")
            assertThat(moodle.kept.value).isEmpty()
        }

    @Test
    fun `leaving on a slow line doesn't turn the student's own answer into another one`() =
        quizTest {
            val moodle = Moodle()
            val vm = moodle.open()
            vm.onStartAttempt()
            vm.type("one")
            moodle.writesMs = 1
            moodle.takesMs = 2_000
            vm.leave()
            wait(moodle, 30)
            assertThat(moodle.asked.filter { it.startsWith("process") }).containsExactly("process 1")
            assertThat(moodle.kept.value).isEmpty()

            moodle.answeredElsewhere(1, "from elsewhere")
            vm.resumeAttempt(id)
            wait(moodle, 30)
            assertThat(vm.shown).isEqualTo("from elsewhere")
            assertThat(vm.attempt.leftOut).isEmpty()
            vm.closeAttempt()
        }

    @Test
    fun `coming back while the last save is still on its way waits for it`() =
        quizTest {
            val moodle = Moodle()
            val vm = betterWhileSaving(moodle)
            vm.leave()
            moodle.takesMs = 1_000
            vm.resumeAttempt(id)
            wait(moodle, 120)
            assertThat(vm.shown).isEqualTo("one, better")
            assertThat(vm.attempt.leftOut).isEmpty()
            assertThat(moodle.answers).containsEntry(1, "one, better")
            vm.closeAttempt()
        }

    @Test
    fun `asking twice to go on with an attempt doesn't take away what was typed since`() =
        quizTest {
            val moodle = Moodle().apply { takesMs = 1_000 }
            val vm = moodle.open()
            vm.resumeAttempt(id)
            assertThat(vm.attemptUi.value).isEqualTo(AttemptUiState.Resuming)
            vm.resumeAttempt(id)
            wait(moodle, 2)
            vm.type("one")
            wait(moodle, 10)
            assertThat(vm.shown).isEqualTo("one")
            vm.closeAttempt()
        }

    @Test
    fun `leaving, ending the app and coming back at any moment loses nothing`() = repeat(500) { seed ->
        val random = Random(seed)
        val moodle = Moodle().apply { writesMs = 1 }
        quizTest {
            var vm = moodle.open()
            vm.onStartAttempt()
            wait(moodle, 1)
            var typed = ""
            fun check() = (vm.attemptUi.value as? AttemptUiState.InProgress)?.let {
                assertWithMessage("attempt $seed, told").that(it.leftOut).isEmpty()
            }
            repeat(200) { second ->
                moodle.isDown = random.nextInt(4) == 0
                moodle.losesNextReply = random.nextInt(4) == 0
                moodle.takesMs = if (random.nextInt(3) == 0) random.nextLong(0, 9_000) else 0
                val isOpen = vm.attemptUi.value is AttemptUiState.InProgress
                when (random.nextInt(12)) {
                    in 0..3 -> if (isOpen) {
                        typed = "$seed-$second" + " ".repeat(random.nextInt(2))
                        vm.type(typed)
                    }
                    4 -> vm.onSaveDraft()
                    5 -> if (isOpen) vm.leave()
                    6 -> {
                        vm.onScreen(false)
                        wait(moodle, 1)
                        vm.viewModelScope.cancel()
                        vm = moodle.open()
                    }
                    in 7..9 -> if (vm.attemptUi.value == AttemptUiState.Idle) vm.resumeAttempt(id)
                    else -> Unit
                }
                wait(moodle, 1)
                check()
            }
            moodle.isDown = false
            moodle.losesNextReply = false
            moodle.takesMs = 0
            wait(moodle, 60)
            if (vm.attemptUi.value == AttemptUiState.Idle) vm.resumeAttempt(id)
            wait(moodle, 90)
            check()
            assertWithMessage("attempt $seed, answer").that(moodle.answers[1]).isEqualTo(typed.trim())
            vm.closeAttempt()
            vm.viewModelScope.cancel()
        }
    }

    @Test
    fun `leaving the attempt still saves its answers`() {
        val moodle = Moodle()
        during(moodle) { vm ->
            vm.type("one")
            vm.onSaveDraft()
            vm.closeAttempt()
            assertThat(moodle.answers).containsEntry(1, "one")
            assertThat(vm.attemptUi.value).isEqualTo(AttemptUiState.Idle)
        }
    }

    @Test
    fun `a submission whose answer got lost isn't told as a failure for good`() {
        val moodle = Moodle()
        during(moodle) { vm ->
            vm.type("one")
            moodle.losesNextReply = true
            vm.onSubmit()
            assertThat(vm.shown).isEqualTo("one")
            vm.onSubmit()
            assertThat(vm.told()).isInstanceOf(QuizDetailOneShotEvent.AttemptClosed::class.java)
            assertThat(vm.attemptUi.value).isInstanceOf(AttemptUiState.Reviewing::class.java)
            assertThat(moodle.answers).containsEntry(1, "one")
        }
    }

    // The end of the time

    /** Nothing else may be asked about an attempt whose answers are missing once it is over. */
    private fun Moodle.assertOnlySubmittedAfterEnd(askedBefore: Int) =
        assertThat(asked.drop(askedBefore).filterNot { it.startsWith("process") || it.startsWith("submit") }).isEmpty()

    @Test
    fun `answers go with the submission when the time runs out during an outage`() {
        val moodle = Moodle(end = start.plusSeconds(100))
        during(moodle) { vm ->
            vm.type("one")
            moodle.isDown = true
            wait(moodle, 100)
            vm.onTimeUp()
            assertThat(vm.attempt.timeUp).isTrue()
            assertThat(vm.attempt.unsaved).isTrue()
            assertThat(vm.shown).isEqualTo("one")
            val before = moodle.asked.size

            wait(moodle, 20)
            moodle.isDown = false
            wait(moodle, 16)
            assertThat(moodle.state).isEqualTo(AttemptState.Finished)
            assertThat(moodle.answers).containsEntry(1, "one")
            moodle.assertOnlySubmittedAfterEnd(before)
            assertThat(vm.told()).isEqualTo(QuizDetailOneShotEvent.TimeUp(late = false))
            assertThat(vm.attemptUi.value).isInstanceOf(AttemptUiState.Reviewing::class.java)
        }
    }

    @Test
    fun `the student is told when the last answers came too late`() {
        val moodle = Moodle(end = start.plusSeconds(100))
        during(moodle) { vm ->
            vm.type("one")
            moodle.isDown = true
            wait(moodle, 100)
            vm.onTimeUp()
            wait(moodle, 120)
            moodle.isDown = false
            wait(moodle, 16)
            assertThat(moodle.answers).containsEntry(1, "")
            assertThat(vm.told()).isEqualTo(QuizDetailOneShotEvent.TimeUp(late = false))
            assertThat(moodle.stayed).containsExactly("one")
        }
    }

    @Test
    fun `a clock that is fast, or an end that was moved, submits nothing early`() {
        val moodle = Moodle(end = start.plusSeconds(100))
        during(moodle) { vm ->
            vm.type("one")
            moodle.end = start.plusSeconds(400)
            vm.onTimeUp()
            assertThat(moodle.state).isEqualTo(AttemptState.InProgress)
            assertThat(moodle.answers).containsEntry(1, "one")
            assertThat(vm.attempt.timeUp).isFalse()
            assertThat(vm.attempt.page.endsAt).isEqualTo(start.plusSeconds(400))

            vm.type("one, better")
            wait(moodle, 400)
            vm.onTimeUp()
            assertThat(moodle.state).isEqualTo(AttemptState.Finished)
            assertThat(moodle.answers).containsEntry(1, "one, better")
        }
    }

    @Test
    fun `whatever happens around the end, the attempt is submitted and no answer is lost without a word`() = repeat(500) { seed ->
        val random = Random(seed)
        val moodle = Moodle(end = start.plusSeconds(40), graceS = 600L.takeIf { random.nextBoolean() }, closes = random.nextBoolean()).apply {
            appAheadS = random.nextLong(-4, 5)
            takesMs = random.nextLong(0, 2_500)
        }
        val down = random.nextInt(0, 60).let { it..it + random.nextInt(0, 20) }
        val extendedAt = random.nextInt(20, 80)
        during(moodle) { vm ->
            val told = mutableListOf<QuizDetailOneShotEvent>()
            backgroundScope.launch { vm.oneShotEvents.collect { told += it } }
            wait(moodle, 6)
            var typed = ""
            for (second in 1..300) {
                val attempt = vm.attemptUi.value as? AttemptUiState.InProgress ?: break
                moodle.isDown = second in down
                if (second == extendedAt && moodle.state == AttemptState.InProgress) {
                    moodle.end = moodle.now.plusSeconds(random.nextLong(1, 40))
                }
                if (second < 70 && random.nextInt(4) == 0) {
                    typed = "$seed-$second"
                    vm.type(typed)
                }
                // As the page does every second.
                if (attempt.page.endsAt!! <= moodle.elearningTime()) vm.onTimeUp()
                wait(moodle, 1)
            }
            assertWithMessage("attempt $seed is over").that(moodle.state).isEqualTo(AttemptState.Finished)
            val warned = moodle.stayed == listOf(typed) || told.any { it is QuizDetailOneShotEvent.AttemptClosed }
            if (!warned) assertWithMessage("attempt $seed, answer").that(moodle.answers[1]).isEqualTo(typed)
        }
    }

    @Test
    fun `an answer that came too late is told also after leaving the attempt`() {
        val moodle = Moodle(end = start.plusSeconds(100))
        during(moodle) { vm ->
            wait(moodle, 90)
            vm.type("one")
            moodle.losesNextReply = true
            vm.onSaveDraft()
            wait(moodle, 9)
            vm.type("one, better")
            // Longer than E-Learning takes answers after the end.
            moodle.takesMs = 65_000
            vm.leave()
            wait(moodle, 140)
            assertThat(moodle.answers).containsEntry(1, "one")
            assertThat(moodle.stayed).containsExactly("one, better")
        }
    }

    @Test
    fun `an answer changed after a save whose answer got lost still arrives after leaving the attempt`() {
        val moodle = Moodle(end = start.plusSeconds(100))
        during(moodle) { vm ->
            changedAfterLostReply(moodle, vm)
            moodle.takesMs = 1_500
            vm.leave()
            wait(moodle, 20)
            assertThat(moodle.answers).containsEntry(1, "one, changed")
            assertThat(moodle.stayed).isEmpty()
        }
    }

    @Test
    fun `an answer typed while the submission is on its way is told as left behind`() {
        val moodle = Moodle(end = start.plusSeconds(100))
        during(moodle) { vm ->
            vm.type("one")
            wait(moodle, 101)
            moodle.takesMs = 1_500
            vm.onTimeUp()
            wait(moodle, 1)
            vm.type("one, better")
            wait(moodle, 5)
            assertThat(moodle.answers).containsEntry(1, "one")
            assertThat(vm.told()).isEqualTo(QuizDetailOneShotEvent.TimeUp(late = false))
            assertThat(moodle.stayed).containsExactly("one, better")
        }
    }

    @Test
    fun `a clock a few seconds fast still submits the attempt`() {
        val moodle = Moodle(end = start.plusSeconds(100)).apply { appAheadS = 4 }
        during(moodle) { vm ->
            vm.type("one")
            wait(moodle, 96)
            vm.onTimeUp()
            assertThat(moodle.state).isEqualTo(AttemptState.InProgress)
            vm.type("one, better")
            wait(moodle, 16)
            assertThat(moodle.state).isEqualTo(AttemptState.Finished)
            assertThat(moodle.answers).containsEntry(1, "one, better")
        }
    }

    @Test
    fun `an attempt with a grace period is submitted too, after its answers`() {
        val moodle = Moodle(end = start.plusSeconds(100), graceS = 600)
        during(moodle) { vm ->
            wait(moodle, 90)
            vm.type("one")
            wait(moodle, 10)
            val before = moodle.asked.size
            moodle.losesNextReply = false
            vm.onTimeUp()
            assertThat(moodle.asked.drop(before)).containsExactly("summary", "process 1", "submit 0").inOrder()
            assertThat(moodle.state).isEqualTo(AttemptState.Finished)
            assertThat(moodle.answers).containsEntry(1, "one")
        }
    }

    @Test
    fun `with a grace period, a slow look doesn't use up E-Learning's minute`() {
        val moodle = Moodle(end = start.plusSeconds(200), graceS = 600)
        during(moodle) { vm ->
            wait(moodle, 195)
            vm.type("one")
            wait(moodle, 5)
            moodle.takesMs = 20_000
            vm.onTimeUp()
            wait(moodle, 60)
            assertThat(moodle.answers).containsEntry(1, "one")
        }
    }

    @Test
    fun `with a grace period, answers after E-Learning's minute aren't told as submitted`() {
        val moodle = Moodle(end = start.plusSeconds(100), graceS = 600)
        during(moodle) { vm ->
            wait(moodle, 90)
            moodle.isDown = true
            vm.type("one")
            wait(moodle, 10)
            vm.onTimeUp()
            wait(moodle, 70)
            moodle.isDown = false
            wait(moodle, 16)
            assertThat(moodle.state).isEqualTo(AttemptState.Finished)
            assertThat(moodle.answers).containsEntry(1, "")
            assertThat(vm.told()).isEqualTo(QuizDetailOneShotEvent.TimeUp(late = false))
            assertThat(moodle.stayed).containsExactly("one")
        }
    }

    // Only waiting to be submitted

    /**
     * Opens the quiz [seconds] after the end of an attempt with a grace period that this device's list
     * still has as going on, with an [answer] that never reached E-Learning.
     */
    private fun afterTheEnd(
        seconds: Long = 30,
        answer: String? = null,
        graceS: Long? = 600,
        closes: Boolean = false,
        handling: OverdueHandling = if (graceS != null) OverdueHandling.GracePeriod else OverdueHandling.AutoSubmit,
        block: suspend TestScope.(Moodle, QuizDetailViewModel) -> Unit,
    ) = quizTest {
        val moodle = Moodle(end = start.plusSeconds(100), graceS = graceS, closes = closes, handling = handling)
        if (answer != null) {
            leftUnsent(moodle, before = "")
            moodle.kept.value = moodle.kept.value.map { it.copy(fields = it.fields + ("q1:answer" to answer)) }
        }
        val vm = moodle.open()
        moodle.listed = AttemptState.InProgress
        moodle.now = start.plusSeconds(100 + seconds)
        block(moodle, vm)
    }

    private fun Moodle.assertNotSubmitted() {
        assertThat(asked.filter { it.startsWith("submit") }).isEmpty()
        assertThat(state).isEqualTo(AttemptState.Overdue)
    }

    @Test
    fun `opening an attempt that only waits to be submitted leaves that to the student`() {
        // Both when this device knows already and when E-Learning has to say so.
        for (isKnown in listOf(true, false)) afterTheEnd { moodle, vm ->
            if (isKnown) {
                moodle.state = AttemptState.Overdue
                moodle.listed = null
            }
            vm.resumeAttempt(id)
            assertThat(vm.attemptUi.value).isEqualTo(AttemptUiState.Overdue(id))
            moodle.assertNotSubmitted()
            // Past the grace period any question about the attempt would end it.
            val before = moodle.asked.size
            repeat(10) {
                vm.onScreen(it % 2 == 1)
                vm.pullToRefresh()
                wait(moodle, 59)
            }
            assertThat(moodle.asked).hasSize(before)
            moodle.assertNotSubmitted()

            vm.submitOverdue(id)
            assertThat(moodle.state).isEqualTo(AttemptState.Finished)
            assertThat(vm.oneShotEvents.first()).isEqualTo(QuizDetailOneShotEvent.TimeUp(late = false))
        }
    }

    @Test
    fun `while the list can't be loaded, going on with an attempt past its end doesn't give it up`() {
        // Also when this device doesn't have the quiz, only when its attempt ends.
        for (hasQuiz in listOf(true, false)) afterTheEnd(seconds = 630) { moodle, vm ->
            moodle.state = AttemptState.Overdue
            moodle.isForgotten = !hasQuiz
            moodle.listsEnd = true
            moodle.listIsDown = true
            vm.resumeAttempt(id)
            assertThat(moodle.asked).isEmpty()
            moodle.assertNotSubmitted()
            assertThat(vm.attemptUi.value).isEqualTo(AttemptUiState.Idle)
            assertThat(vm.oneShotEvents.first()).isInstanceOf(QuizDetailOneShotEvent.RefreshFailed::class.java)

            moodle.listIsDown = false
            vm.resumeAttempt(id)
            assertThat(vm.attemptUi.value).isEqualTo(AttemptUiState.Overdue(id))
        }
    }

    @Test
    fun `an answer E-Learning has already isn't kept again for an attempt that waits to be submitted`() =
        afterTheEnd(seconds = 200, answer = "one") { moodle, vm ->
            moodle.state = AttemptState.Overdue
            moodle.answers[1] = "one"
            vm.resumeAttempt(id)
            assertThat(vm.attemptUi.value).isEqualTo(AttemptUiState.Overdue(id))
            assertThat(moodle.kept.value).isEmpty()
        }

    @Test
    fun `answers kept on this device go while E-Learning still takes them, without submitting`() =
        afterTheEnd(seconds = 5, answer = "one") { moodle, vm ->
            vm.resumeAttempt(id)
            assertThat(moodle.answers).containsEntry(1, "one")
            moodle.assertNotSubmitted()
            wait(moodle, 120)
            vm.submitOverdue(id)
            assertThat(moodle.state).isEqualTo(AttemptState.Finished)
            assertThat(vm.oneShotEvents.first()).isEqualTo(QuizDetailOneShotEvent.TimeUp(late = false))
        }

    @Test
    fun `answers that E-Learning refuses don't get in the way of submitting, and the student is told`() {
        // Pressed on the quiz page, and after having looked at the attempt first.
        for (looksFirst in listOf(false, true)) afterTheEnd(seconds = 200, answer = "one") { moodle, vm ->
            moodle.state = AttemptState.Overdue
            if (looksFirst) {
                vm.resumeAttempt(id)
                assertThat(vm.attemptUi.value).isEqualTo(AttemptUiState.Overdue(id))
                assertThat(moodle.kept.value).hasSize(1)
            }
            vm.submitOverdue(id)
            assertThat(moodle.asked.last()).isEqualTo("submit 1")
            assertThat(moodle.state).isEqualTo(AttemptState.Finished)
            assertThat(moodle.answers).containsEntry(1, "")
            assertThat(vm.oneShotEvents.first()).isEqualTo(QuizDetailOneShotEvent.TimeUp(late = false))
            assertThat(moodle.stayed).containsExactly("one")
        }
    }

    @Test
    fun `answers E-Learning took although it seemed too late aren't told as missing`() =
        afterTheEnd(seconds = 40, answer = "one") { moodle, vm ->
            vm.resumeAttempt(id)
            assertThat(moodle.answers).containsEntry(1, "one")
            vm.submitOverdue(id)
            assertThat(vm.oneShotEvents.first()).isEqualTo(QuizDetailOneShotEvent.TimeUp(late = false))
        }

    @Test
    fun `once the grace period is over the student is told that nothing was submitted`() {
        // Given up by the submission itself, or by E-Learning before it.
        for (isGivenUp in listOf(false, true)) for (answer in listOf(null, "one")) for (closes in listOf(false, true)) {
            afterTheEnd(seconds = 700, answer, closes = closes) { moodle, vm ->
                moodle.state = if (isGivenUp) AttemptState.Abandoned else AttemptState.Overdue
                vm.submitOverdue(id)
                assertThat(moodle.state).isEqualTo(AttemptState.Abandoned)
                assertThat(vm.attemptUi.value).isInstanceOf(AttemptUiState.Reviewing::class.java)
                assertThat(vm.oneShotEvents.first()).isEqualTo(QuizDetailOneShotEvent.NotSubmitted)
            }
        }
    }

    @Test
    fun `in the minute after the grace period the attempt is still submitted`() {
        for (answer in listOf(null, "one")) for (closes in listOf(false, true)) {
            afterTheEnd(seconds = 630, answer, closes = closes) { moodle, vm ->
                moodle.state = AttemptState.Overdue
                vm.submitOverdue(id)
                assertThat(moodle.asked).containsExactly(if (answer == null) "submit 0" else "submit 1")
                assertThat(moodle.state).isEqualTo(AttemptState.Finished)
                assertThat(vm.oneShotEvents.first()).isEqualTo(QuizDetailOneShotEvent.TimeUp(late = false))
                assertThat(moodle.stayed).isEqualTo(listOfNotNull(answer))
            }
        }
    }

    @Test
    fun `going on with an older list in the minute after the grace period doesn't give the attempt up`() {
        for (closes in listOf(false, true)) afterTheEnd(seconds = 630, closes = closes) { moodle, vm ->
            moodle.state = AttemptState.Overdue
            vm.resumeAttempt(id)
            assertThat(vm.attemptUi.value).isEqualTo(AttemptUiState.Overdue(id))
            assertThat(moodle.asked).isEmpty()
            moodle.assertNotSubmitted()
            vm.submitOverdue(id)
            assertThat(moodle.state).isEqualTo(AttemptState.Finished)
        }
    }

    @Test
    fun `an attempt still listed as open after the quiz has closed doesn't fail again and again`() {
        // E-Learning ends the attempt by itself without a grace period.
        for (seconds in listOf(5L, 200L)) afterTheEnd(seconds, graceS = null, closes = true) { moodle, vm ->
            vm.resumeAttempt(id)
            assertThat(moodle.state).isEqualTo(AttemptState.Finished)
            assertThat(vm.attemptUi.value).isInstanceOf(AttemptUiState.Reviewing::class.java)
            assertThat(vm.oneShotEvents.first()).isEqualTo(QuizDetailOneShotEvent.TimeUp(late = false))
        }
        afterTheEnd(630, closes = true) { moodle, vm ->
            vm.resumeAttempt(id)
            assertThat(vm.attemptUi.value).isEqualTo(AttemptUiState.Overdue(id))
            moodle.assertNotSubmitted()
            vm.submitOverdue(id)
            assertThat(moodle.state).isEqualTo(AttemptState.Finished)
        }
        // By now E-Learning takes no submission either, and the student hears so without asking for one.
        afterTheEnd(700, closes = true) { moodle, vm ->
            vm.resumeAttempt(id)
            assertThat(moodle.asked).containsExactly("process 0")
            assertThat(moodle.state).isEqualTo(AttemptState.Abandoned)
            assertThat(vm.oneShotEvents.first()).isEqualTo(QuizDetailOneShotEvent.NotSubmitted)
        }
    }

    @Test
    fun `turning the page after the quiz closed early leads to the result`() {
        val moodle = Moodle(end = start.plusSeconds(100), closes = true)
        during(moodle) { vm ->
            wait(moodle, 5)
            moodle.end = start.plusSeconds(10)
            wait(moodle, 6)
            vm.loadPage(1)
            assertThat(vm.attemptUi.value).isInstanceOf(AttemptUiState.Reviewing::class.java)
            assertThat(vm.told()).isInstanceOf(QuizDetailOneShotEvent.AttemptClosed::class.java)
        }
    }

    @Test
    fun `an answer that arrived already doesn't hold back the one beside it`() =
        afterTheEnd(seconds = 5) { moodle, vm ->
            moodle.state = AttemptState.Overdue
            moodle.answeredElsewhere(1, "one")
            moodle.kept.value = listOf("one", "two").mapIndexed { index, text ->
                val (sequence, answer) = "q${index + 1}:sequencecheck" to "q${index + 1}:answer"
                AttemptAnswer(
                    slot = index + 1,
                    fields = mapOf(sequence to "1", answer to text),
                    known = listOf(mapOf(sequence to "1", answer to ""), mapOf(answer to text)),
                )
            }
            moodle.losesNext = "summary"
            vm.submitOverdue(id)
            assertThat(moodle.state).isEqualTo(AttemptState.Finished)
            assertThat(moodle.answers).containsExactly(1, "one", 2, "two")
            assertThat(vm.oneShotEvents.first()).isEqualTo(QuizDetailOneShotEvent.TimeUp(late = false))
        }

    @Test
    fun `submitting during an outage can be asked for again and loses nothing`() =
        afterTheEnd(answer = "one") { moodle, vm ->
            moodle.state = AttemptState.Overdue
            moodle.isDown = true
            vm.submitOverdue(id)
            assertThat(vm.attemptUi.value).isEqualTo(AttemptUiState.Overdue(id))
            assertThat(vm.oneShotEvents.first()).isInstanceOf(QuizDetailOneShotEvent.Unclear::class.java)
            assertThat(moodle.kept.value).hasSize(1)
            moodle.isDown = false
            wait(moodle, 60)
            moodle.assertNotSubmitted()
            vm.submitOverdue(id)
            assertThat(moodle.state).isEqualTo(AttemptState.Finished)
        }

    /** On an attempt whose end was moved forward, which this device doesn't know, [typed] and just past it. */
    private fun endedEarlier(typed: String?, block: suspend TestScope.(Moodle, QuizDetailViewModel) -> Unit) =
        during(Moodle(end = start.plusSeconds(100), graceS = 600).also { earlier = it }) { vm ->
            val moodle = earlier!!
            wait(moodle, 5)
            moodle.end = start.plusSeconds(10)
            wait(moodle, 6)
            typed?.let { vm.type(it) }
            block(moodle, vm)
        }

    private var earlier: Moodle? = null

    @Test
    fun `time that turns out to be up on turning the page hands the attempt in, with the answer still to send`() {
        for (typed in listOf(null, "one")) endedEarlier(typed) { moodle, vm ->
            vm.loadPage(1)
            wait(moodle, 30)
            assertThat(moodle.state).isEqualTo(AttemptState.Finished)
            assertThat(moodle.answers).containsEntry(1, typed.orEmpty())
            assertThat(moodle.asked.filter { it.startsWith("submit") }).hasSize(1)
            assertThat(vm.told()).isEqualTo(QuizDetailOneShotEvent.TimeUp(late = false))
            assertThat(vm.attemptUi.value).isInstanceOf(AttemptUiState.Reviewing::class.java)
        }
    }

    @Test
    fun `what is typed while the page turns goes along with the submission`() = endedEarlier(null) { moodle, vm ->
        moodle.takesMs = 1_000
        vm.loadPage(1)
        vm.type("one")
        wait(moodle, 20)
        assertThat(moodle.state).isEqualTo(AttemptState.Finished)
        assertThat(moodle.answers).containsEntry(1, "one")
    }

    @Test
    fun `a save that arrives after the end submits nothing once the student has left`() {
        val moodle = Moodle(end = start.plusSeconds(100), graceS = 600)
        during(moodle) { vm ->
            wait(moodle, 98)
            vm.type("one")
            moodle.takesMs = 3_000
            vm.onSaveDraft()
            vm.closeAttempt()
            wait(moodle, 30)
            moodle.assertNotSubmitted()
            assertThat(moodle.answers).containsEntry(1, "one")
        }
    }

    @Test
    fun `starting an attempt leads to one that is still open, and doesn't have E-Learning look at that`() {
        for (handling in OverdueHandling.entries) {
            val graceS = 600L.takeIf { handling == OverdueHandling.GracePeriod }
            afterTheEnd(graceS = graceS, handling = handling) { moodle, vm ->
                vm.onStartAttempt()
                val ended = if (graceS != null) AttemptState.Overdue else AttemptState.Finished
                assertThat(moodle.asked).doesNotContain("start")
                assertThat(moodle.state).isEqualTo(ended)
            }
        }
    }

    @Test
    fun `starting an attempt finds an open one that this device didn't know of, before E-Learning gives it up`() =
        afterTheEnd(graceS = null, handling = OverdueHandling.AutoAbandon) { moodle, vm ->
            moodle.isForgotten = true
            moodle.listRefreshed = { moodle.isForgotten = false }
            vm.onStartAttempt()
            assertThat(moodle.asked).containsExactly("process 0")
            assertThat(moodle.state).isEqualTo(AttemptState.Finished)
            assertThat(vm.oneShotEvents.first()).isEqualTo(QuizDetailOneShotEvent.TimeUp(late = false))
        }

    // About when its last moment passes, with nothing kept on this device

    /** What has E-Learning look at the time, and give up an attempt that is late for it. */
    private val Moodle.looks get() = asked.filter { it == "page" || it == "summary" || it == "start" }

    @Test
    fun `opened just after its last moment, an attempt isn't given up`() {
        for (isListedOverdue in listOf(false, true)) {
            // In the minute after the grace period, also where E-Learning keeps the quiz's settings back.
            for (isKept in listOf(false, true)) afterTheEnd(seconds = 630) { moodle, vm ->
                moodle.keepsSettings = isKept
                if (isListedOverdue) moodle.state = AttemptState.Overdue
                vm.resumeAttempt(id)
                wait(moodle, 5)
                assertThat(moodle.asked).isEqualTo(if (isListedOverdue) emptyList() else listOf("process 0"))
                moodle.assertNotSubmitted()
                assertThat(vm.attemptUi.value).isEqualTo(AttemptUiState.Overdue(id))
                repeat(2) { vm.submitOverdue(id) }
                assertThat(moodle.asked.filter { it.startsWith("submit") }).hasSize(1)
                assertThat(moodle.looks).isEmpty()
                assertThat(moodle.state).isEqualTo(AttemptState.Finished)
            }
        }
        // Without a grace period E-Learning takes it as soon as it hears of it.
        for (handling in listOf(OverdueHandling.AutoAbandon, OverdueHandling.AutoSubmit)) for (isKept in listOf(false, true)) {
            afterTheEnd(graceS = null, handling = handling) { moodle, vm ->
                moodle.keepsSettings = isKept
                vm.resumeAttempt(id)
                assertThat(moodle.asked).containsExactly("process 0")
                assertThat(moodle.state).isEqualTo(AttemptState.Finished)
                assertThat(vm.attemptUi.value).isInstanceOf(AttemptUiState.Reviewing::class.java)
                assertThat(vm.oneShotEvents.first()).isEqualTo(QuizDetailOneShotEvent.TimeUp(late = false))
            }
        }
    }

    /** The ways a quiz deals with late attempts, each also where E-Learning keeps that to itself. */
    private fun everyQuiz(block: (handling: OverdueHandling, graceS: Long?, keepsSettings: Boolean) -> Unit) {
        for (handling in OverdueHandling.entries) for (keepsSettings in listOf(false, true)) {
            block(handling, 600L.takeIf { handling == OverdueHandling.GracePeriod }, keepsSettings)
        }
    }

    @Test
    fun `answers that never arrived go with the first step after the end, which counts them for a minute`() =
        everyQuiz { handling, graceS, keepsSettings ->
            for (seconds in listOf(1L, 30L, 58L, 62L, 300L)) {
                afterTheEnd(seconds, answer = "changed", graceS = graceS, handling = handling) { moodle, vm ->
                    moodle.keepsSettings = keepsSettings
                    moodle.takesMs = 100
                    vm.resumeAttempt(id)
                    wait(moodle, 5)
                    val case = "$handling, $seconds s, ${if (keepsSettings) "unknown" else "known"}"
                    assertWithMessage(case).that(moodle.asked.first { it != "summary" }).isEqualTo("process 1")
                    assertWithMessage(case).that(moodle.asked).doesNotContain("process 0")
                    val counts = seconds < 60
                    assertWithMessage(case).that(moodle.answers[1]).isEqualTo(if (counts) "changed" else "")
                    if (graceS != null) {
                        moodle.assertNotSubmitted()
                        assertWithMessage(case).that(vm.attemptUi.value).isEqualTo(AttemptUiState.Overdue(id))
                    } else {
                        assertWithMessage(case).that(moodle.state).isEqualTo(AttemptState.Finished)
                        assertWithMessage(case).that(vm.oneShotEvents.first()).isEqualTo(QuizDetailOneShotEvent.TimeUp(late = false))
                    }
                    // What didn't count stays, and WaitingAnswers tells the student which answers they are.
                    if (!counts) assertWithMessage(case).that(moodle.stayed).containsExactly("changed")
                }
            }
        }

    @Test
    fun `before the end nothing goes out without answers`() = everyQuiz { handling, graceS, keepsSettings ->
        for (left in listOf(110L, 90L, 60L, 25L, 21L)) for (kept in listOf(null, "one")) {
            afterTheEnd(-left, answer = kept, graceS = graceS, handling = handling) { moodle, vm ->
                moodle.keepsSettings = keepsSettings
                // The answer kept here is there already.
                if (kept != null) moodle.answeredElsewhere(1, kept)
                vm.resumeAttempt(id)
                assertThat(moodle.asked).contains("page")
                assertThat(moodle.asked).doesNotContain("process 0")
                assertThat(moodle.state).isEqualTo(AttemptState.InProgress)
                vm.closeAttempt()
            }
        }
    }

    @Test
    fun `a step whose reply is lost goes out once, and the list says what became of the attempt`() =
        everyQuiz { handling, graceS, keepsSettings ->
            for (kept in listOf(null, "changed")) for (listIsDown in listOf(false, true)) {
                // Within a known grace period the questions say it as well.
                if (kept == null && graceS != null && !keepsSettings) continue
                afterTheEnd(graceS = graceS, answer = kept, handling = handling) { moodle, vm ->
                    moodle.keepsSettings = keepsSettings
                    val steps = { moodle.asked.filter { it.startsWith("process") || it.startsWith("submit") } }
                    val step = if (kept == null) "process 0" else "process 1"
                    // The list goes down while the step is on its way.
                    moodle.losesNextReply = true
                    if (listIsDown) moodle.afterStep = { moodle.listIsDown = true }
                    vm.resumeAttempt(id)
                    assertThat(steps()).containsExactly(step)
                    if (listIsDown) {
                        assertThat(vm.attemptUi.value).isEqualTo(AttemptUiState.Idle)
                        assertThat(vm.oneShotEvents.first()).isInstanceOf(QuizDetailOneShotEvent.Unclear::class.java)
                        wait(moodle, 60)
                        assertThat(steps()).containsExactly(step)
                        moodle.afterStep = {}
                        moodle.listIsDown = false
                        vm.resumeAttempt(id)
                    }
                    if (graceS != null) {
                        assertThat(vm.attemptUi.value).isEqualTo(AttemptUiState.Overdue(id))
                        moodle.assertNotSubmitted()
                    } else {
                        assertThat(steps()).containsExactly(step)
                        assertThat(vm.oneShotEvents.first()).isEqualTo(QuizDetailOneShotEvent.TimeUp(late = false))
                        assertThat(moodle.kept.value).isEmpty()
                    }
                    if (kept != null) assertThat(moodle.answers).containsEntry(1, "changed")
                }
            }
        }

    @Test
    fun `while there is time left, a lost reply leaves no doubt about a submission`() = everyQuiz { handling, graceS, _ ->
        afterTheEnd(-60, answer = "changed", graceS = graceS, handling = handling) { moodle, vm ->
            moodle.losesNextReply = true
            vm.resumeAttempt(id)
            assertThat(moodle.asked.filter { it.startsWith("process") }).containsExactly("process 1")
            assertThat(vm.attemptUi.value).isEqualTo(AttemptUiState.Idle)
            assertThat(vm.oneShotEvents.first()).isInstanceOf(QuizDetailOneShotEvent.RefreshFailed::class.java)
        }
    }

    @Test
    fun `a step that never arrived is said to be unclear, and only opening the attempt again sends another`() =
        everyQuiz { handling, graceS, keepsSettings ->
            afterTheEnd(graceS = graceS, handling = handling) { moodle, vm ->
                moodle.keepsSettings = keepsSettings
                // Within a known grace period the questions say it as well.
                if (graceS != null && !keepsSettings) return@afterTheEnd
                moodle.losesNext = "process 0"
                vm.resumeAttempt(id)
                assertThat(vm.oneShotEvents.first()).isInstanceOf(QuizDetailOneShotEvent.Unclear::class.java)
                wait(moodle, 60)
                assertThat(moodle.asked).isEmpty()
                vm.resumeAttempt(id)
                assertThat(moodle.asked).containsExactly("process 0")
                assertThat(moodle.state).isEqualTo(if (graceS != null) AttemptState.Overdue else AttemptState.Finished)
            }
        }

    @Test
    fun `with the attempt on screen, a step whose reply is lost isn't repeated before the list has spoken`() =
        everyQuiz { handling, graceS, _ ->
            val moodle = Moodle(end = start.plusSeconds(100), graceS = graceS, handling = handling)
            during(moodle) { vm ->
                wait(moodle, 101)
                val before = moodle.asked.size
                moodle.losesNextReply = true
                moodle.listIsDown = true
                vm.onTimeUp()
                wait(moodle, 120)
                assertThat(moodle.asked.drop(before)).containsExactly("process 0")
                moodle.listIsDown = false
                wait(moodle, 20)
                assertThat(moodle.asked.drop(before))
                    .containsExactlyElementsIn(if (graceS != null) listOf("process 0", "submit 0") else listOf("process 0")).inOrder()
                assertThat(moodle.state).isEqualTo(AttemptState.Finished)
                assertThat(vm.told()).isEqualTo(QuizDetailOneShotEvent.TimeUp(late = false))
            }
        }

    @Test
    fun `where the student's own submission gets no reply, the list says whether it arrived`() {
        for (listIsDown in listOf(false, true)) afterTheEnd { moodle, vm ->
            vm.resumeAttempt(id)
            moodle.losesNextReply = true
            moodle.listIsDown = listIsDown
            vm.submitOverdue(id)
            assertThat(moodle.asked.filter { it.startsWith("submit") }).hasSize(1)
            if (listIsDown) {
                assertThat(vm.attemptUi.value).isEqualTo(AttemptUiState.Overdue(id))
                assertThat(vm.oneShotEvents.first()).isInstanceOf(QuizDetailOneShotEvent.Unclear::class.java)
            } else {
                assertThat(vm.oneShotEvents.first()).isEqualTo(QuizDetailOneShotEvent.TimeUp(late = false))
            }
        }
    }

    @Test
    fun `where E-Learning keeps the quiz's settings back, an attempt opened in its grace period waits for the student`() =
        afterTheEnd { moodle, vm ->
            moodle.keepsSettings = true
            vm.resumeAttempt(id)
            wait(moodle, 60)
            assertThat(vm.attemptUi.value).isEqualTo(AttemptUiState.Overdue(id))
            moodle.assertNotSubmitted()
        }

    @Test
    fun `with time left and a device clock that says otherwise, the questions come`() {
        for (handling in OverdueHandling.entries) afterTheEnd(
            seconds = -60, graceS = 600L.takeIf { handling == OverdueHandling.GracePeriod }, handling = handling,
        ) { moodle, vm ->
            moodle.appAheadS = 690
            vm.resumeAttempt(id)
            assertThat(vm.attempt.page.questions).hasSize(1)
            assertThat(moodle.state).isEqualTo(AttemptState.InProgress)
            vm.closeAttempt()
        }
    }

    @Test
    fun `opened offline after its end, nothing is asked but how it stands, and that again`() =
        afterTheEnd(graceS = null, handling = OverdueHandling.AutoAbandon) { moodle, vm ->
            moodle.isDown = true
            vm.resumeAttempt(id)
            assertThat(vm.attemptUi.value).isEqualTo(AttemptUiState.Idle)
            assertThat(vm.oneShotEvents.first()).isInstanceOf(QuizDetailOneShotEvent.RefreshFailed::class.java)
            moodle.isDown = false
            vm.resumeAttempt(id)
            assertThat(moodle.asked).containsExactly("process 0")
            assertThat(moodle.state).isEqualTo(AttemptState.Finished)
        }

    @Test
    fun `opened on a slow line in the last seconds, the attempt is handed in rather than given up`() {
        for (left in listOf(3L, 6L)) afterTheEnd(seconds = -left, graceS = null, handling = OverdueHandling.AutoAbandon) { moodle, vm ->
            moodle.takesMs = 2_500
            vm.resumeAttempt(id)
            wait(moodle, 30)
            assertThat(moodle.looks).isEmpty()
            assertThat(moodle.state).isEqualTo(AttemptState.Finished)
        }
    }

    @Test
    fun `opened on a slow line shortly before the end, the attempt isn't given up either`() {
        for (left in 7L..26L) for (ahead in listOf(-4L, 0L, 4L)) for (lineMs in listOf(200L, 1_500L, 2_500L, 3_500L)) for (starts in listOf(false, true)) {
            afterTheEnd(seconds = -left, graceS = null, handling = OverdueHandling.AutoAbandon) { moodle, vm ->
                moodle.takesMs = lineMs
                moodle.appAheadS = ahead
                if (starts) vm.onStartAttempt() else vm.resumeAttempt(id)
                wait(moodle, 40)
                assertWithMessage("$left s left, $ahead s ahead, $lineMs ms, ${if (starts) "started" else "resumed"}")
                    .that(moodle.state).isNotEqualTo(AttemptState.Abandoned)
                // Only one that found time left is followed by another.
                assertThat(moodle.asked.count { it == "process 0" }).isAtMost(2)
                vm.closeAttempt()
            }
        }
    }

    @Test
    fun `while the list can't be read, no attempt is started, since one may be open that this device doesn't know of`() =
        afterTheEnd(graceS = null, handling = OverdueHandling.AutoAbandon) { moodle, vm ->
            moodle.isForgotten = true
            moodle.listIsDown = true
            vm.onStartAttempt()
            assertThat(moodle.asked).isEmpty()
            assertThat(moodle.state).isEqualTo(AttemptState.InProgress)
            assertThat(vm.attemptUi.value).isEqualTo(AttemptUiState.Idle)
            assertThat(vm.oneShotEvents.first()).isInstanceOf(QuizDetailOneShotEvent.RefreshFailed::class.java)
        }

    @Test
    fun `an answer changed again and again in the last seconds arrives, and one from elsewhere still stays`() {
        for (isElsewhere in listOf(false, true)) {
            val moodle = Moodle(end = start.plusSeconds(100), handling = OverdueHandling.AutoAbandon)
            during(moodle) { vm ->
                // From here on the page isn't loaded again, which would bring the number of now.
                wait(moodle, 93)
                for (text in listOf("one", "two", "three")) {
                    vm.type(text)
                    vm.onSaveDraft()
                    wait(moodle, 1)
                    assertThat(moodle.answers).containsEntry(1, text)
                }
                if (isElsewhere) repeat(2) { moodle.answeredElsewhere(1, "from elsewhere") }
                vm.type("four")
                wait(moodle, 4)
                vm.onTimeUp()
                wait(moodle, 5)
                assertThat(moodle.looks.count { it == "summary" }).isEqualTo(0)
                assertThat(moodle.state).isEqualTo(AttemptState.Finished)
                assertThat(moodle.answers).containsEntry(1, if (isElsewhere) "from elsewhere" else "four")
                assertThat(moodle.kept.value.map { it.fields["q1:answer"] }).isEqualTo(if (isElsewhere) listOf("four") else emptyList<String>())
            }
        }
    }

    @Test
    fun `an answer that gives way to one from elsewhere stays here as it was typed last`() {
        // Both when it is too late to ask what E-Learning has and with time left.
        for (isOver in listOf(true, false)) {
            val moodle = Moodle(end = start.plusSeconds(if (isOver) 100 else 1_000), handling = OverdueHandling.AutoAbandon)
            during(moodle) { vm ->
                wait(moodle, 95)
                moodle.answeredElsewhere(1, "from elsewhere")
                vm.type("one")
                wait(moodle, 5)
                moodle.takesMs = 1_500
                if (isOver) vm.onTimeUp() else vm.onSaveDraft()
                wait(moodle, 1)
                vm.type("one, better")
                wait(moodle, 15)
                assertThat(moodle.answers).containsEntry(1, "from elsewhere")
                assertThat(moodle.kept.value.map { it.fields["q1:answer"] }).containsExactly("one, better")
                assertThat(moodle.kept.value.single().leftOut).isNotEqualTo(LeftOut.No)
            }
        }
    }

    @Test
    fun `an answer from elsewhere doesn't cost an attempt whose time is up`() {
        for (keepsSettings in listOf(false, true)) {
            afterTheEnd(answer = "changed", graceS = null, handling = OverdueHandling.AutoAbandon) { moodle, vm ->
                moodle.keepsSettings = keepsSettings
                moodle.answeredElsewhere(1, "from elsewhere")
                vm.resumeAttempt(id)
                assertThat(moodle.looks).isEmpty()
                assertThat(moodle.state).isEqualTo(AttemptState.Finished)
                assertThat(moodle.answers).containsEntry(1, "from elsewhere")
                assertThat(moodle.kept.value.map { it.leftOut }).containsExactly(LeftOut.Untold)
            }
        }
        // Where the grace period is shorter than the time E-Learning takes answers for.
        afterTheEnd(seconds = 40, answer = "changed", graceS = 30) { moodle, vm ->
            moodle.state = AttemptState.Overdue
            moodle.answeredElsewhere(1, "from elsewhere")
            vm.submitOverdue(id)
            assertThat(moodle.looks).isEmpty()
            assertThat(moodle.state).isEqualTo(AttemptState.Finished)
            assertThat(moodle.answers).containsEntry(1, "from elsewhere")
            assertThat(moodle.kept.value).hasSize(1)
        }
        val onPage = Moodle(end = start.plusSeconds(100), handling = OverdueHandling.AutoAbandon)
        during(onPage) { vm ->
            wait(onPage, 95)
            onPage.answeredElsewhere(1, "from elsewhere")
            vm.type("one")
            wait(onPage, 5)
            vm.onTimeUp()
            wait(onPage, 5)
            assertThat(onPage.state).isEqualTo(AttemptState.Finished)
            assertThat(onPage.answers).containsEntry(1, "from elsewhere")
            assertThat(onPage.kept.value.map { it.leftOut }).containsExactly(LeftOut.Untold)
        }
    }

    @Test
    fun `whatever is done around the end, a quiz that gives late attempts up gets this one`() = repeat(300) { seed ->
        val random = Random(seed)
        val moodle = Moodle(end = start.plusSeconds(40), handling = OverdueHandling.AutoAbandon).apply {
            appAheadS = random.nextLong(-4, 5)
            takesMs = random.nextLong(0, 2_500)
            keepsSettings = random.nextBoolean()
        }
        val down = random.nextInt(0, 60).let { it..it + random.nextInt(0, 20) }
        during(moodle) { vm ->
            val told = mutableListOf<QuizDetailOneShotEvent>()
            backgroundScope.launch { vm.oneShotEvents.collect { told += it } }
            wait(moodle, 6)
            val typed = mutableMapOf<Int, String>()
            for (second in 1..200) {
                val attempt = vm.attemptUi.value as? AttemptUiState.InProgress ?: break
                moodle.isDown = second in down
                val slot = attempt.page.questions.single().slot
                when (random.nextInt(6)) {
                    0 -> "$seed-$second".let { typed[slot] = it; vm.type(it) }
                    1 -> vm.loadPage(if (slot == 1) 1 else 0)
                }
                // As the page does every second.
                if (attempt.page.endsAt!! <= moodle.elearningTime()) vm.onTimeUp()
                wait(moodle, 1)
            }
            assertWithMessage("attempt $seed is handed in").that(moodle.state).isEqualTo(AttemptState.Finished)
            if (told.any { it is QuizDetailOneShotEvent.AttemptClosed }) return@during
            for ((slot, text) in typed) if (moodle.answers[slot] != text) {
                assertWithMessage("attempt $seed, answer $slot").that(moodle.kept.value.map { it.fields["q$slot:answer"] }).contains(text)
            }
        }
    }

    @Test
    fun `turning the page after the end submits the answers first`() {
        val moodle = Moodle(end = start.plusSeconds(100))
        during(moodle) { vm ->
            wait(moodle, 95)
            vm.type("one")
            wait(moodle, 10)
            val before = moodle.asked.size
            vm.loadPage(1)
            moodle.assertOnlySubmittedAfterEnd(before)
            assertThat(moodle.answers).containsEntry(1, "one")
            assertThat(vm.attemptUi.value).isInstanceOf(AttemptUiState.Reviewing::class.java)
        }
    }

    // Opening it again

    /** Types "changed" over [before] while E-Learning is down, and leaves. */
    private suspend fun TestScope.leftUnsent(moodle: Moodle, before: String) {
        moodle.answers[1] = before
        val vm = moodle.open()
        vm.onStartAttempt()
        vm.type("changed")
        moodle.isDown = true
        vm.onSaveDraft()
        vm.closeAttempt()
        moodle.isDown = false
        moodle.asked.clear()
        assertThat(moodle.kept.value).hasSize(1)
        testScheduler.runCurrent()
    }

    private fun resuming(moodle: Moodle, before: String = "before", meanwhile: Moodle.() -> Unit = {}, check: suspend (QuizDetailViewModel) -> Unit) =
        quizTest {
            leftUnsent(moodle, before)
            moodle.meanwhile()
            val vm = moodle.open()
            vm.resumeAttempt(id)
            check(vm)
            vm.closeAttempt()
        }

    @Test
    fun `an answer changed during an outage is back when E-Learning still has the one before`() {
        val moodle = Moodle()
        resuming(moodle) { vm ->
            assertThat(vm.shown).isEqualTo("changed")
            assertThat(vm.attempt.leftOut).isEmpty()
            assertThat(moodle.answers).containsEntry(1, "changed")
            assertThat(moodle.kept.value).isEmpty()
        }
    }

    @Test
    fun `an answer E-Learning already has is neither sent again nor told`() {
        val moodle = Moodle()
        resuming(moodle, meanwhile = { answeredElsewhere(1, "changed") }) { vm ->
            assertThat(vm.shown).isEqualTo("changed")
            assertThat(vm.attempt.leftOut).isEmpty()
            assertThat(moodle.asked).containsExactly("summary", "page")
        }
    }

    @Test
    fun `another device's answer stays, with the one given here beside it`() {
        val moodle = Moodle()
        resuming(moodle, meanwhile = { answeredElsewhere(1, "from elsewhere") }) { vm ->
            assertThat(vm.shown).isEqualTo("from elsewhere")
            assertThat(vm.attempt.leftOut).containsExactly(LeftOutAnswer(1, "changed"))
            assertThat(moodle.answers).containsEntry(1, "from elsewhere")
            // Given again, it is the student's own choice.
            vm.type("changed")
            assertThat(vm.attempt.leftOut).isEmpty()
        }
        // The attempt moved on elsewhere, even if the answer reads the same again.
        val back = Moodle()
        resuming(back, meanwhile = { answeredElsewhere(1, "other"); answeredElsewhere(1, "before") }) { vm ->
            assertThat(vm.attempt.leftOut).containsExactly(LeftOutAnswer(1, "changed"))
        }
    }

    @Test
    fun `an answer the web page has only saved by itself stays too`() {
        val moodle = Moodle()
        resuming(moodle, meanwhile = { autosavedElsewhere(1, "from elsewhere") }) { vm ->
            assertThat(moodle.answers).containsEntry(1, "from elsewhere")
            assertThat(vm.attempt.leftOut).containsExactly(LeftOutAnswer(1, "changed"))
        }
        // Somebody was there since, even if it reads the same as before.
        val same = Moodle()
        resuming(same, meanwhile = { autosavedElsewhere(1, "before") }) { vm ->
            assertThat(same.answers).containsEntry(1, "before")
            assertThat(vm.attempt.leftOut).containsExactly(LeftOutAnswer(1, "changed"))
        }
    }

    @Test
    fun `it stays also shortly before the end`() {
        val moodle = Moodle(end = start.plusSeconds(100))
        resuming(moodle, meanwhile = { autosavedElsewhere(1, "from elsewhere"); now = start.plusSeconds(50) }) { vm ->
            assertThat(moodle.answers).containsEntry(1, "from elsewhere")
            assertThat(vm.attempt.leftOut).containsExactly(LeftOutAnswer(1, "changed"))
        }
    }

    @Test
    fun `it stays also after the end with a grace period`() {
        val moodle = Moodle(end = start.plusSeconds(100), graceS = 600)
        resuming(moodle, meanwhile = { autosavedElsewhere(1, "from elsewhere"); now = start.plusSeconds(130) }) {
            assertThat(moodle.answers).containsEntry(1, "from elsewhere")
        }
    }

    @Test
    fun `it stays also when a save is tried again after an outage`() {
        val moodle = Moodle()
        during(moodle) { vm ->
            vm.type("changed")
            moodle.isDown = true
            vm.onSaveDraft()
            wait(moodle, 5)
            assertThat(vm.attempt.unsaved).isTrue()
            moodle.autosavedElsewhere(1, "from elsewhere")
            moodle.isDown = false
            wait(moodle, 60)
            assertThat(moodle.answers).containsEntry(1, "from elsewhere")
        }
    }

    @Test
    fun `it stays also when E-Learning has just answered here`() {
        val moodle = Moodle()
        during(moodle) { vm ->
            vm.type("changed")
            wait(moodle, 30)
            moodle.autosavedElsewhere(1, "from elsewhere")
            wait(moodle, 40)
            assertThat(moodle.answers).containsEntry(1, "from elsewhere")
            assertThat(vm.attempt.leftOut).containsExactly(LeftOutAnswer(1, "changed"))
        }
    }

    @Test
    fun `it stays also in the last seconds, on the page and when that is opened again`() {
        val moodle = Moodle(end = start.plusSeconds(100))
        during(moodle) { vm ->
            wait(moodle, 50)
            moodle.isDown = true
            vm.type("changed")
            vm.onSaveDraft()
            moodle.autosavedElsewhere(1, "from elsewhere")
            moodle.now = start.plusSeconds(85)
            moodle.isDown = false
            vm.onSaveDraft()
            wait(moodle, 1)
            assertThat(moodle.answers).containsEntry(1, "from elsewhere")
            assertThat(vm.attempt.leftOut).containsExactly(LeftOutAnswer(1, "changed"))
        }
        val opened = Moodle(end = start.plusSeconds(100))
        resuming(opened, meanwhile = { autosavedElsewhere(1, "from elsewhere"); now = start.plusSeconds(85) }) { vm ->
            assertThat(opened.answers).containsEntry(1, "from elsewhere")
            assertThat(vm.attempt.leftOut).containsExactly(LeftOutAnswer(1, "changed"))
        }
    }

    @Test
    fun `in the last seconds an answer doesn't wait for a look that fails or takes long`() {
        for (isSlow in listOf(false, true)) {
            val moodle = Moodle(end = start.plusSeconds(100))
            during(moodle) { vm ->
                wait(moodle, 85)
                vm.type("changed")
                if (isSlow) moodle.takesMs = 3_000 else moodle.losesNext = "summary"
                vm.onSaveDraft()
                // Three seconds for the look and as many for the save to arrive; the look's answer takes six.
                wait(moodle, 7)
                assertThat(moodle.answers).containsEntry(1, "changed")
                assertThat(moodle.state).isEqualTo(AttemptState.InProgress)
            }
        }
    }

    @Test
    fun `what is typed while the result of an attempt submitted elsewhere loads is told as left behind`() {
        val moodle = Moodle()
        during(moodle) { vm ->
            vm.type("one")
            moodle.state = AttemptState.Finished
            moodle.listRefreshed = { if (vm.attemptUi.value is AttemptUiState.InProgress) vm.type("one, better") }
            vm.onSaveDraft()
            assertThat(vm.attemptUi.value).isInstanceOf(AttemptUiState.Reviewing::class.java)
            assertThat(moodle.stayed).containsExactly("one, better")
        }
    }

    @Test
    fun `an answer that gives way is told with the ended attempt, unless the student could see it`() {
        val seen = LeftOut.Told
        val unseen = LeftOut.Untold
        val leavings = listOf<Pair<(QuizDetailViewModel) -> Unit, LeftOut>>(
            { vm: QuizDetailViewModel -> vm.onSaveDraft() } to seen,
            { vm: QuizDetailViewModel -> vm.onSaveDraft(); vm.closeAttempt() } to unseen,
            { vm: QuizDetailViewModel -> vm.onScreen(false) } to unseen,
        )
        for ((leaving, leftOut) in leavings) for (comesBack in listOf(false, true)) {
            val moodle = Moodle()
            during(moodle) { vm ->
                vm.type("changed")
                moodle.answeredElsewhere(1, "web")
                // It turns out only once the student has left.
                moodle.takesMs = 500
                leaving(vm)
                wait(moodle, 5)
                assertThat(moodle.answers).containsEntry(1, "web")
                assertThat(moodle.kept.value.single().leftOut).isEqualTo(leftOut)
                if (comesBack) vm.onScreen(true)
                testScheduler.runCurrent()
                val isSeen = leftOut == seen || (comesBack && vm.attemptUi.value is AttemptUiState.InProgress)
                assertThat(moodle.kept.value.single().leftOut).isEqualTo(if (isSeen) seen else unseen)

                // Submitted on the web, and the app started anew.
                moodle.state = AttemptState.Finished
                moodle.turns = AttemptTurns()
                val waiting = moodle.waitingAnswers()
                waiting.start(backgroundScope, isInFront)
                testScheduler.runCurrent()
                val replaced = waiting.ended.first()?.replaced.orEmpty()
                assertThat(replaced).isEqualTo(if (isSeen) emptyList() else listOf(EndedAnswer(1, "1", "changed")))
            }
        }
    }

    @Test
    fun `an attempt that opens behind the student's back tells nothing yet`() = quizTest {
        val moodle = Moodle()
        leftUnsent(moodle, "before")
        moodle.answeredElsewhere(1, "web")
        val vm = moodle.open(isDrawn = false)
        vm.resumeAttempt(id)
        testScheduler.runCurrent()
        assertThat(vm.attempt.leftOut).hasSize(1)
        assertThat(moodle.kept.value.single().leftOut).isEqualTo(LeftOut.Untold)
        vm.onScreen(true)
        testScheduler.runCurrent()
        assertThat(moodle.kept.value.single().leftOut).isEqualTo(LeftOut.Told)
        vm.closeAttempt()
    }

    @Test
    fun `an answer that gives way as the attempt is submitted isn't dropped unseen`() {
        val moodle = Moodle(end = start.plusSeconds(100), graceS = 600)
        during(moodle) { vm ->
            vm.type("changed")
            moodle.answeredElsewhere(1, "web")
            moodle.now = start.plusSeconds(101)
            vm.onTimeUp()
            wait(moodle, 5)
            assertThat(moodle.state).isEqualTo(AttemptState.Finished)
            assertThat(moodle.answers).containsEntry(1, "web")
            assertThat(moodle.kept.value.single().leftOut).isNotEqualTo(LeftOut.Told)
        }
    }

    @Test
    fun `an answer that gave way before isn't sent where E-Learning can't be asked`() {
        for (graceS in listOf(null, 60L)) for (seconds in listOf(90L, 120L)) for (submits in listOf(false, true)) {
            val moodle = Moodle(end = start.plusSeconds(100), graceS = graceS)
            quizTest {
                leftUnsent(moodle, "before")
                moodle.autosavedElsewhere(1, "newer")
                moodle.kept.value = moodle.kept.value.map { it.copy(leftOut = LeftOut.Untold) }
                moodle.now = start.plusSeconds(seconds)
                val vm = moodle.open()
                if (submits) vm.submitOverdue(id) else vm.resumeAttempt(id)
                testScheduler.runCurrent()
                assertThat(moodle.asked).isNotEmpty()
                assertWithMessage("$graceS $seconds $submits").that(moodle.answers).containsEntry(1, "newer")
                vm.closeAttempt()
            }
        }
    }

    @Test
    fun `an answer stored by an older version goes only to a question still open`() {
        fun Moodle.asStoredBefore() { kept.value = kept.value.map { it.copy(known = null) } }
        val open = Moodle()
        resuming(open, before = "", meanwhile = { asStoredBefore() }) { vm ->
            assertThat(open.answers).containsEntry(1, "changed")
            assertThat(vm.attempt.leftOut).isEmpty()
        }
        val answered = Moodle()
        resuming(answered, before = "before", meanwhile = { asStoredBefore() }) { vm ->
            assertThat(answered.answers).containsEntry(1, "before")
            assertThat(vm.attempt.leftOut).containsExactly(LeftOutAnswer(1, "changed"))
        }
        val arrived = Moodle()
        resuming(arrived, meanwhile = { asStoredBefore(); answeredElsewhere(1, "changed") }) { vm ->
            assertThat(vm.shown).isEqualTo("changed")
            assertThat(vm.attempt.leftOut).isEmpty()
        }
    }

    @Test
    fun `without E-Learning's answers nothing kept is sent or lost`() {
        val moodle = Moodle()
        resuming(moodle, meanwhile = { isDown = true }) { vm ->
            assertThat(vm.attemptUi.value).isEqualTo(AttemptUiState.Idle)
            assertThat(moodle.asked).isEmpty()
            assertThat(moodle.kept.value).hasSize(1)
        }
    }

    @Test
    fun `opened again after the end, the kept answers go with the submission`() {
        val moodle = Moodle(end = start.plusSeconds(100))
        resuming(moodle, meanwhile = { now = start.plusSeconds(130) }) { vm ->
            assertThat(moodle.asked.first()).isEqualTo("process 1")
            assertThat(moodle.answers).containsEntry(1, "changed")
            assertThat(moodle.state).isEqualTo(AttemptState.Finished)
            assertThat(vm.told()).isEqualTo(QuizDetailOneShotEvent.TimeUp(late = false))
        }
    }

    @Test
    fun `opened again shortly before the end, the attempt goes on with the kept answers`() {
        val moodle = Moodle(end = start.plusSeconds(100))
        resuming(moodle, meanwhile = { now = start.plusSeconds(50) }) { vm ->
            assertThat(moodle.answers).containsEntry(1, "changed")
            assertThat(vm.shown).isEqualTo("changed")
            assertThat(moodle.state).isEqualTo(AttemptState.InProgress)
        }
    }

    // Sent from anywhere in the app

    private val account = MutableStateFlow<Account?>(mockk(relaxed = true) { every { id } returns AccountId("acc-1") })
    private val isOnline = MutableStateFlow(true)
    private val isInFront = MutableStateFlow(true)

    /** Leaves "changed" unsent over "before", and has the app go on without the quiz page. */
    private fun waiting(
        moodle: Moodle = Moodle(),
        meanwhile: Moodle.() -> Unit = {},
        block: suspend TestScope.(WaitingAnswers) -> Unit,
    ) = quizTest {
        leftUnsent(moodle, "before")
        moodle.turns = AttemptTurns()
        moodle.meanwhile()
        val waiting = moodle.waitingAnswers()
        waiting.start(backgroundScope, isInFront)
        testScheduler.runCurrent()
        block(waiting)
    }

    private fun Moodle.waitingAnswers() = WaitingAnswers(
        observeActiveAccount = mockk { every { this@mockk.invoke() } returns account },
        observeConnectivity = mockk { every { this@mockk.invoke() } returns isOnline },
        observeKept = ObserveKeptAnswersUseCase(this),
        observeQuiz = ObserveQuizUseCase(this),
        observeAttempts = ObserveQuizAttemptsUseCase(this),
        refreshAttempts = RefreshQuizAttemptsUseCase(this),
        loadQuestions = LoadAttemptQuestionsUseCase(this),
        loadReview = LoadAttemptReviewUseCase(this),
        saveDraft = SaveQuizDraftUseCase(this),
        leaveOut = LeaveOutAnswersUseCase(this),
        dropKept = DropKeptAnswersUseCase(this),
        waitingTold = WaitingAnswersToldUseCase(this),
        elearningTime = ElearningTimeUseCase(this),
        turns = turns,
    )

    @Test
    fun `an answer left on this device goes by itself once the app is open`() {
        val moodle = Moodle(end = start.plusSeconds(3600))
        waiting(moodle) {
            assertThat(moodle.answers).containsEntry(1, "changed")
            assertThat(moodle.kept.value).isEmpty()
            assertThat(moodle.state).isEqualTo(AttemptState.InProgress)
            assertThat(moodle.asked).containsExactly("summary", "process 1").inOrder()
            wait(moodle, 600)
            assertThat(moodle.asked).hasSize(2)
        }
    }

    @Test
    fun `nothing goes while the app is behind, offline or with another account`() {
        for (stop in listOf(isInFront, isOnline)) {
            stop.value = false
            val moodle = Moodle()
            waiting(moodle) {
                wait(moodle, 300)
                assertThat(moodle.asked).isEmpty()
                stop.value = true
                testScheduler.runCurrent()
                assertThat(moodle.answers).containsEntry(1, "changed")
            }
        }
        val mine = account.value
        account.value = null
        val moodle = Moodle()
        waiting(moodle) {
            wait(moodle, 300)
            assertThat(moodle.asked).isEmpty()
            account.value = mine
            testScheduler.runCurrent()
            assertThat(moodle.answers).containsEntry(1, "changed")
        }
    }

    @Test
    fun `an outage is tried ever less often, and at once when the line comes back`() {
        val moodle = Moodle()
        var rounds = 0
        waiting(moodle, meanwhile = { isDown = true; listRefreshed = { rounds++ } }) {
            wait(moodle, 1_800)
            assertThat(rounds).isIn(6..10)
            moodle.isDown = false
            isOnline.value = false
            testScheduler.runCurrent()
            isOnline.value = true
            testScheduler.runCurrent()
            assertThat(moodle.answers).containsEntry(1, "changed")
        }
    }

    @Test
    fun `a newer answer from elsewhere stays, and this one is left alone`() {
        val ways = listOf<Moodle.() -> Unit>({ answeredElsewhere(1, "web") }, { autosavedElsewhere(1, "web") })
        for (way in ways) {
            val moodle = Moodle()
            waiting(moodle, meanwhile = way) {
                wait(moodle, 1_200)
                assertThat(moodle.answers).containsEntry(1, "web")
                assertThat(moodle.asked).containsExactly("summary")
                assertThat(moodle.kept.value.single().leftOut).isEqualTo(LeftOut.Untold)
            }
        }
    }

    @Test
    fun `it waits while somebody works on the same page on the web`() {
        val moodle = Moodle()
        waiting(moodle, meanwhile = { onOnePage = true; autosavedElsewhere(2, "web") }) {
            wait(moodle, 540)
            assertThat(moodle.asked).doesNotContain("process 1")
            wait(moodle, 120)
            assertThat(moodle.answers).containsEntry(1, "changed")
            assertThat(moodle.answers).containsEntry(2, "web")
        }
    }

    @Test
    fun `nothing is asked or sent in the last seconds, after the end or in the grace period`() {
        for (graceS in listOf(null, 600L)) for (seconds in listOf(85L, 99L, 101L, 200L)) {
            val moodle = Moodle(end = start.plusSeconds(100), graceS = graceS)
            waiting(moodle, meanwhile = { now = start.plusSeconds(seconds) }) {
                wait(moodle, 400)
                assertThat(moodle.asked).isEmpty()
                assertThat(moodle.kept.value).hasSize(1)
            }
        }
    }

    @Test
    fun `an attempt open on the quiz page is left to that page`() {
        val moodle = Moodle()
        isInFront.value = false
        waiting(moodle) {
            val vm = moodle.page()
            vm.resumeAttempt(id)
            vm.type("newer")
            moodle.asked.clear()
            isInFront.value = true
            wait(moodle, 50)
            assertThat(moodle.asked).isEmpty()
            wait(moodle, 20)
            assertThat(moodle.answers).containsEntry(1, "newer")
            vm.closeAttempt()
        }
    }

    @Test
    fun `answers left when the attempt ended are told once, until the student has seen them`() {
        for (isHidden in listOf(false, true)) for (state in listOf(AttemptState.Finished, AttemptState.Abandoned)) {
            val moodle = Moodle()
            waiting(moodle, meanwhile = { this.state = state; hidesReview = isHidden }) { waiting ->
                val told = waiting.ended.first()!!
                assertThat(told.quizName).isEqualTo("Quiz")
                val answer = EndedAnswer(1, "1", "changed")
                assertThat(told.missing).isEqualTo(if (isHidden) emptyList() else listOf(answer))
                assertThat(told.unsure).isEqualTo(if (isHidden) listOf(answer) else emptyList())
                assertThat(moodle.kept.value).hasSize(1)
                waiting.seen(told)
                assertThat(waiting.ended.first()).isNull()
                assertThat(moodle.kept.value).isEmpty()
                assertThat(moodle.asked).isEmpty()
            }
        }
    }

    @Test
    fun `answers another attempt leaves while one is being sent are seen too`() {
        val moodle = Moodle()
        waiting(moodle, meanwhile = { takesMs = 500 }) { waiting ->
            wait(moodle, 1)
            assertThat(moodle.answers).containsEntry(1, "before")
            moodle.others.value = listOf(KeptAnswers(AttemptId(8), quizId, "Other", moodle.kept.value))
            wait(moodle, 60)
            assertThat(moodle.answers).containsEntry(1, "changed")
            assertThat(waiting.ended.first()?.attemptId).isEqualTo(AttemptId(8))
        }
    }

    @Test
    fun `a notice that was sure stays so when the quiz is hidden afterwards`() {
        val moodle = Moodle(end = start.plusSeconds(100))
        waiting(moodle, meanwhile = { state = AttemptState.Finished; now = start.plusSeconds(101) }) { waiting ->
            val told = waiting.ended.first()!!
            assertThat(told.missing).hasSize(1)
            moodle.hidesQuiz = true
            isInFront.value = false
            testScheduler.runCurrent()
            isInFront.value = true
            wait(moodle, 600)
            assertThat(waiting.ended.first()).isEqualTo(told)
        }
    }

    @Test
    fun `answers another attempt leaves while a hidden quiz is asked about don't wait for the pause`() {
        val moodle = Moodle()
        var rounds = 0
        waiting(moodle, meanwhile = {
            hidesQuiz = true
            // By then the pause is at its longest.
            listRefreshed = {
                if (++rounds == 6) others.value = listOf(KeptAnswers(AttemptId(8), QuizId(51), "Other", kept.value))
            }
        }) { waiting ->
            waiting.seen(waiting.ended.first()!!)
            while (rounds < 6) wait(moodle, 1)
            wait(moodle, 5)
            assertThat(waiting.ended.first()?.attemptId).isEqualTo(AttemptId(8))
        }
    }

    @Test
    fun `it makes way when the student opens the attempt just then`() {
        val moodle = Moodle()
        waiting(moodle, meanwhile = { takesMs = 1_500 }) {
            wait(moodle, 1)
            val vm = moodle.page()
            vm.resumeAttempt(id)
            wait(moodle, 30)
            // Its look was on the way already; the save is the page's, which then loads itself again.
            assertThat(moodle.asked).containsExactly("summary", "summary", "page", "process 1", "page").inOrder()
            assertThat(moodle.answers).containsEntry(1, "changed")
            assertThat(vm.shown).isEqualTo("changed")
            assertThat(vm.attempt.leftOut).isEmpty()
            vm.closeAttempt()
        }
    }

    @Test
    fun `a hidden quiz doesn't slow the answers of another one down`() {
        val moodle = Moodle(end = start.plusSeconds(700))
        waiting(moodle, meanwhile = {
            onOnePage = true
            autosavedElsewhere(2, "web")
            hidesOthers = true
            others.value = listOf(KeptAnswers(AttemptId(8), QuizId(51), "Hidden", kept.value))
        }) {
            wait(moodle, 590)
            assertThat(moodle.answers).containsEntry(1, "before")
            wait(moodle, 60)
            assertThat(moodle.answers).containsEntry(1, "changed")
        }
    }

    @Test
    fun `an answer the review doesn't show is told apart from one that is surely missing`() {
        val moodle = Moodle()
        waiting(moodle, meanwhile = {
            state = AttemptState.Finished
            kept.value += kept.value.single().copy(slot = 3, number = "3", text = "unseen")
        }) { waiting ->
            val told = waiting.ended.first()!!
            assertThat(told.missing).containsExactly(EndedAnswer(1, "1", "changed"))
            assertThat(told.unsure).containsExactly(EndedAnswer(3, "3", "unseen"))
        }
    }

    @Test
    fun `the student is told also when E-Learning shows nothing of the quiz any more`() {
        val moodle = Moodle(end = start.plusSeconds(100), graceS = 600)
        waiting(moodle, meanwhile = { hidesQuiz = true; now = start.plusSeconds(101) }) { waiting ->
            // The teacher may show it again before the grace period is over.
            wait(moodle, 600)
            assertThat(waiting.ended.first()).isNull()
            wait(moodle, 400)
            val told = waiting.ended.first()!!
            assertThat(told.missing).isEmpty()
            assertThat(told.unsure).containsExactly(EndedAnswer(1, "1", "changed"))
            assertThat(moodle.asked).isEmpty()
            // Shown again before the student has closed the notice, the attempt still waits for them.
            assertThat(moodle.kept.value).hasSize(1)
            moodle.hidesQuiz = false
            moodle.state = AttemptState.Overdue
            wait(moodle, 310)
            assertThat(waiting.ended.first()).isNull()
            assertThat(moodle.kept.value).hasSize(1)
        }
    }

    @Test
    fun `the end counts also once the hidden quiz has gone from this device`() {
        for (graceS in listOf(null, 600L)) {
            val moodle = Moodle(end = start.plusSeconds(100), graceS = graceS)
            waiting(moodle, meanwhile = { hidesQuiz = true; isForgotten = true; now = start.plusSeconds(101) }) { waiting ->
                wait(moodle, 50 + (graceS ?: 0))
                assertThat(waiting.ended.first()).isNull()
                wait(moodle, 400)
                assertThat(waiting.ended.first()!!.unsure).containsExactly(EndedAnswer(1, "1", "changed"))
            }
        }
    }

    @Test
    fun `answers for a hidden quiz without an end are told once, and go when it is back`() {
        val moodle = Moodle()
        waiting(moodle, meanwhile = { hidesQuiz = true }) { waiting ->
            val told = waiting.ended.first()!!
            assertThat(told.waiting).containsExactly(EndedAnswer(1, "1", "changed"))
            assertThat(told.missing + told.unsure).isEmpty()
            wait(moodle, 700)
            assertThat(waiting.ended.first()).isEqualTo(told)
            waiting.seen(told)
            wait(moodle, 700)
            assertThat(waiting.ended.first()).isNull()
            assertThat(moodle.stayed).containsExactly("changed")

            // Nor when the app is started again.
            val next = moodle.waitingAnswers()
            next.start(backgroundScope, isInFront)
            wait(moodle, 700)
            assertThat(next.ended.first()).isNull()

            moodle.hidesQuiz = false
            wait(moodle, 310)
            assertThat(moodle.answers).containsEntry(1, "changed")
            assertThat(moodle.kept.value).isEmpty()
        }
    }

    @Test
    fun `an answer that arrived after all isn't told as missing, nor one of an older version`() {
        val arrived = Moodle()
        waiting(arrived, meanwhile = { state = AttemptState.Finished; answers[1] = "changed" }) { waiting ->
            assertThat(waiting.ended.first()).isNull()
            assertThat(arrived.kept.value).isEmpty()
        }
        val old = Moodle()
        waiting(old, meanwhile = { state = AttemptState.Finished; kept.value = kept.value.map { it.copy(text = null) } }) { waiting ->
            assertThat(waiting.ended.first()).isNull()
            assertThat(old.kept.value).isEmpty()
        }
    }

    @Test
    fun `an answer that gave way to a newer one is told as that`() {
        val moodle = Moodle()
        waiting(moodle, meanwhile = { answeredElsewhere(1, "web") }) { waiting ->
            moodle.state = AttemptState.Finished
            isOnline.value = false
            testScheduler.runCurrent()
            isOnline.value = true
            testScheduler.runCurrent()
            val told = waiting.ended.first()!!
            assertThat(told.missing).isEmpty()
            assertThat(told.replaced).containsExactly(EndedAnswer(1, "1", "changed"))
        }
    }

    @Test
    fun `whatever happens, it submits nothing, replaces nothing newer and loses nothing silently`() = repeat(400) { seed ->
        val random = Random(seed)
        val graceS = listOf(null, 60L, 600L).random(random)
        val moodle = Moodle(end = start.plusSeconds(400), graceS = graceS, closes = random.nextBoolean())
        waiting(moodle, meanwhile = { takesMs = random.nextLong(3_000); onOnePage = random.nextBoolean() }) { waiting ->
            var web: String? = null
            var arrived = moodle.answers[1] == "changed"
            repeat(60) {
                val isRunning = moodle.now < moodle.end!!.minusSeconds(1)
                when (random.nextInt(8)) {
                    0 -> moodle.isDown = !moodle.isDown
                    1 -> moodle.losesNextReply = true
                    2 -> isOnline.value = !isOnline.value
                    3 -> isInFront.value = !isInFront.value
                    // In the seconds between the look and the save nothing tells that it is there.
                    4 -> if (isRunning && !moodle.isAsked) moodle.autosavedElsewhere(1, "web $it".also { text -> web = text })
                    5 -> if (isRunning) moodle.answeredElsewhere(1, "web $it".also { text -> web = text })
                }
                wait(moodle, random.nextLong(1, 25))
                if (moodle.answers[1] == "changed") arrived = true
                if (web != null) assertThat(moodle.answers).containsEntry(1, web)
            }
            moodle.isDown = false
            moodle.losesNextReply = false
            if (moodle.state == AttemptState.InProgress || moodle.state == AttemptState.Overdue) moodle.state = AttemptState.Finished
            isOnline.value = false
            isInFront.value = true
            testScheduler.runCurrent()
            isOnline.value = true
            wait(moodle, 700)
            assertThat(moodle.asked.filter { it.startsWith("submit") }).isEmpty()
            val told = waiting.ended.first()
            when {
                moodle.answers[1] == "changed" -> assertWithMessage("$seed").that(told).isNull()
                !arrived -> assertWithMessage("$seed").that(told).isNotNull()
            }
        }
    }

    private companion object {
        /** Far more questions than any course of an attempt here needs. */
        const val ENOUGH = 5_000
    }
}
