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
import it.attendance100.mybicocca.domain.model.elearning.quiz.Quiz
import it.attendance100.mybicocca.domain.model.elearning.quiz.QuizAttempt
import it.attendance100.mybicocca.domain.model.elearning.quiz.QuizAttemptClosedException
import it.attendance100.mybicocca.domain.model.elearning.quiz.QuizAttemptOutOfStepException
import it.attendance100.mybicocca.domain.model.elearning.quiz.QuizId
import it.attendance100.mybicocca.domain.repository.ElearningQuizRepository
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
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flowOf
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

    /** A wrong comparison can make the attempt ask without end, in a time that never passes. */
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

        private suspend fun <T> reach(answer: () -> T): T {
            delay(takesMs)
            return answer().also { delay(takesMs) }
        }
        var losesNextReply = false
        var state = AttemptState.InProgress
        var finishedAt: Instant? = null
        val answers = mutableMapOf(1 to "", 2 to "")
        private val sequence = mutableMapOf(1 to 1, 2 to 1)

        /** What was asked about the attempt, and with how many answers. */
        val asked = mutableListOf<String>()
        val kept = MutableStateFlow<List<AttemptAnswer>>(emptyList())

        fun answeredElsewhere(slot: Int, text: String) {
            answers[slot] = text
            sequence[slot] = sequence.getValue(slot) + 1
        }

        var tried = 0

        private fun ask(what: String) {
            tried++
            if (isDown) throw IOException("no answer")
            asked += what
        }

        /** The summary still answers about an attempt that only waits to be submitted; its pages don't. */
        private fun look(what: String) {
            ask(what)
            val end = end
            if (state == AttemptState.InProgress && end != null && now >= end) {
                state = if (graceS != null) AttemptState.Overdue else AttemptState.Finished
                if (graceS == null) finishedAt = now
            }
            if (state == AttemptState.Overdue && what == "summary") return
            if (state == AttemptState.Overdue) throw IOException("stateoverdue")
            if (state != AttemptState.InProgress) throw QuizAttemptClosedException(IOException("closed"))
        }

        private fun question(slot: Int) = AttemptQuestion(
            slot = slot, type = "shortanswer", pageIndex = slot - 1,
            html = """<div class="formulation"><input type="hidden" name="q$slot:sequencecheck" value="${sequence[slot]}">""" +
                """<div class="qtext">?</div><input type="text" name="q$slot:answer" value="${answers[slot]}"></div>""",
            state = "todo", mark = null, maxMark = 1.0, flagged = false, sequenceCheck = "${sequence[slot]}",
        )

        private fun take(given: List<AttemptAnswer>) {
            if (given.any { it.fields["q${it.slot}:sequencecheck"] != "${sequence[it.slot]}" }) {
                throw QuizAttemptOutOfStepException(IOException("out of sequence"))
            }
            given.forEach {
                val text = it.fields.getValue("q${it.slot}:answer").trim()
                if (answers[it.slot] != text) answeredElsewhere(it.slot, text)
            }
        }

        private fun process(given: List<AttemptAnswer>, submit: Boolean): AttemptState {
            ask("${if (submit) "submit" else "process"} ${given.size}")
            if (state == AttemptState.Finished) throw QuizAttemptClosedException(IOException("closed"))
            val end = end
            val nearlyOver = end != null && now > end.minusSeconds(2)
            val tooLate = end != null && now > end.plusSeconds(60)
            if (submit || (nearlyOver && graceS == null)) {
                if (!tooLate) take(given)
                state = AttemptState.Finished
                finishedAt = if (tooLate && graceS == null) end else now
            } else {
                if (!tooLate) take(given)
                if (nearlyOver) state = AttemptState.Overdue
            }
            if (losesNextReply) {
                losesNextReply = false
                throw IOException("the answer got lost")
            }
            return state
        }

        override fun elearningTime(): Instant = now.plusSeconds(appAheadS)
        override suspend fun startAttempt(accountId: AccountId, quizId: QuizId, force: Boolean) = current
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
            return reach { process(answers, submit = false) }.also {
                delay(writesMs)
                kept.value = kept.value.filterNot { old -> answers.any { it.slot == old.slot && it.fields == old.fields } }
            }
        }

        override suspend fun keepDraft(accountId: AccountId, attemptId: AttemptId, unsent: List<AttemptAnswer>, leftOut: List<Int>) {
            delay(writesMs)
            kept.value = kept.value.filter { old -> old.slot in leftOut && unsent.none { it.slot == old.slot } } + unsent
        }

        override suspend fun submitAttempt(accountId: AccountId, attemptId: AttemptId, answers: List<AttemptAnswer>, timeUp: Boolean) {
            reach { process(answers, submit = true) }
            kept.value = emptyList()
        }

        override suspend fun loadReview(accountId: AccountId, attemptId: AttemptId): AttemptReview = mockk(relaxed = true)

        override fun observe(accountId: AccountId, quizId: QuizId): Flow<Loadable<Quiz>> =
            flowOf(Loadable.Loaded(mockk<Quiz>(relaxed = true) {
                every { timeLimitSeconds } returns null
                every { timeClose } returns end
            }))

        override fun observeAttempts(accountId: AccountId, quizId: QuizId): Flow<Loadable<List<QuizAttempt>>> =
            flowOf(Loadable.Loaded(listOf(QuizAttempt(current, quizId, 1, 1, state, null, start, finishedAt, null, null, false))))
    }

    private fun Moodle.open() = QuizDetailViewModel(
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
        startAttempt = StartQuizAttemptUseCase(this),
        loadAttemptPage = LoadAttemptPageUseCase(this),
        saveDraft = SaveQuizDraftUseCase(this),
        keepDraft = KeepQuizDraftUseCase(this),
        observeDraftAnswers = ObserveDraftAnswersUseCase(this),
        loadAttemptQuestions = LoadAttemptQuestionsUseCase(this),
        elearningTime = ElearningTimeUseCase(this),
        submitAttempt = SubmitQuizAttemptUseCase(this),
        loadReview = LoadAttemptReviewUseCase(this),
    )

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

    private suspend fun QuizDetailViewModel.told(): QuizDetailOneShotEvent =
        oneShotEvents.first { it !is QuizDetailOneShotEvent.AttemptStarted && it !is QuizDetailOneShotEvent.RefreshFailed }

    private fun during(moodle: Moodle, block: suspend TestScope.(QuizDetailViewModel) -> Unit) =
        runTest(mainDispatcherRule.dispatcher) {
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
        runTest(mainDispatcherRule.dispatcher) {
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
        runTest(mainDispatcherRule.dispatcher) {
            val moodle = Moodle()
            betterWhileSaving(moodle).leave()
            wait(moodle, 300)
            assertThat(moodle.answers).containsEntry(1, "one, better")
            assertThat(moodle.kept.value).isEmpty()
        }

    @Test
    fun `leaving on a slow line doesn't turn the student's own answer into another one`() =
        runTest(mainDispatcherRule.dispatcher) {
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
        runTest(mainDispatcherRule.dispatcher) {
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
        runTest(mainDispatcherRule.dispatcher) {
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
        runTest(mainDispatcherRule.dispatcher) {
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
            assertThat(vm.told()).isEqualTo(QuizDetailOneShotEvent.TimeUp(late = true))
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
        val moodle = Moodle(end = start.plusSeconds(40), graceS = 600L.takeIf { random.nextBoolean() }).apply {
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
            val warned = told.any { it is QuizDetailOneShotEvent.AttemptClosed || it == QuizDetailOneShotEvent.TimeUp(late = true) }
            if (!warned) assertWithMessage("attempt $seed, answer").that(moodle.answers[1]).isEqualTo(typed)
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
            assertThat(vm.told()).isEqualTo(QuizDetailOneShotEvent.TimeUp(late = true))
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
            assertThat(moodle.asked.drop(before)).containsExactly("process 1", "submit 0").inOrder()
            assertThat(moodle.state).isEqualTo(AttemptState.Finished)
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
            assertThat(vm.told()).isEqualTo(QuizDetailOneShotEvent.TimeUp(late = true))
        }
    }

    @Test
    fun `an attempt left waiting to be submitted is submitted when it is opened again`() {
        val moodle = Moodle(end = start.plusSeconds(100), graceS = 600).apply {
            now = start.plusSeconds(130)
            state = AttemptState.Overdue
        }
        during(moodle) { vm ->
            assertThat(moodle.state).isEqualTo(AttemptState.Finished)
            assertThat(vm.told()).isEqualTo(QuizDetailOneShotEvent.TimeUp(late = false))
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
        runTest(mainDispatcherRule.dispatcher) {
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
}
