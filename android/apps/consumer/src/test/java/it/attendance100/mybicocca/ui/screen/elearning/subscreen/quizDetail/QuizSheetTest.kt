package it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import androidx.test.core.app.ApplicationProvider
import android.content.Context
import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import io.mockk.coVerifyOrder
import io.mockk.every
import io.mockk.mockk
import io.mockk.verify
import it.attendance100.mybicocca.core.os.DeviceType
import it.attendance100.mybicocca.core.os.LocalDeviceType
import it.attendance100.mybicocca.core.os.LocalHapticManager
import it.attendance100.mybicocca.core.os.LocalIsTestEnvironment
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.elearning.course.CourseId
import it.attendance100.mybicocca.domain.model.elearning.quiz.AttemptId
import it.attendance100.mybicocca.domain.model.elearning.quiz.AttemptPage
import it.attendance100.mybicocca.domain.model.elearning.quiz.AttemptQuestion
import it.attendance100.mybicocca.domain.model.elearning.quiz.AttemptState
import it.attendance100.mybicocca.domain.model.elearning.quiz.OverdueHandling
import it.attendance100.mybicocca.domain.model.elearning.quiz.Quiz
import it.attendance100.mybicocca.domain.model.elearning.quiz.QuizAttempt
import it.attendance100.mybicocca.domain.model.elearning.quiz.QuizId
import it.attendance100.mybicocca.ui.component.feedback.AppSnackbarController
import it.attendance100.mybicocca.ui.component.feedback.LocalAppSnackbarController
import it.attendance100.mybicocca.ui.component.feedback.rememberAppSnackbarController
import it.attendance100.mybicocca.ui.component.modal.LocalSheetDismissControl
import it.attendance100.mybicocca.ui.component.modal.SheetDismissControl
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail.state.AttemptUiState
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail.state.QuizDetailOneShotEvent
import it.attendance100.mybicocca.ui.theme.BicoccaTheme
import it.attendance100.mybicocca.ui.theme.LocalIsOnline
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asFlow
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.IOException
import java.time.Instant
import java.time.ZoneId
import java.util.Locale

/** When the quiz sheet may be closed while it waits for E-Learning, and what it offers for an open attempt. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "it-w411dp-h891dp-420dpi")
class QuizSheetTest {

    @get:Rule
    val compose = createComposeRule()

    private val control = SheetDismissControl {}
    private var fontScale by mutableFloatStateOf(1f)
    private var width by mutableStateOf(411.dp)
    private lateinit var ui: MutableStateFlow<AttemptUiState>

    /** E-Learning's time. */
    private var now = Instant.ofEpochSecond(1_800_000_000)
    private val context = ApplicationProvider.getApplicationContext<Context>()

    /** The sheet with an attempt that [listed] says is still open or not, in a quiz that has closed. */
    private fun show(
        state: AttemptUiState,
        listed: AttemptState? = null,
        hasClosed: Boolean = true,
        quizIs: Quiz.() -> Quiz = { this },
        attempts: List<AttemptState>? = null,
        told: List<QuizDetailOneShotEvent> = emptyList(),
        snackbar: AppSnackbarController? = null,
    ): QuizDetailViewModel {
        val quizId = QuizId(50)
        val ended = now.minusSeconds(60)
        ui = MutableStateFlow(state)
        val viewModel: QuizDetailViewModel = mockk(relaxed = true) {
            every { quiz } returns MutableStateFlow(
                if (listed == null) Loadable.NotYetLoaded
                else Loadable.Loaded(Quiz(quizId, CourseId(3), 9, "Quiz", null, null, ended.takeIf { hasClosed }, null, null, null, 1, null, 1.0, 1.0, null, null, null).quizIs()),
            )
            every { this@mockk.attempts } returns MutableStateFlow(
                if (listed == null) Loadable.NotYetLoaded
                else Loadable.Loaded((attempts ?: listOf(listed)).map { QuizAttempt(AttemptId(7), quizId, 1, 1, it, null, ended.minusSeconds(600), null, null, null, false) }),
            )
            every { bestGrade } returns MutableStateFlow(Loadable.NotYetLoaded)
            every { attemptUi } returns ui
            every { elearningNow() } answers { now }
            every { onTimeUp() } answers { (ui.value as? AttemptUiState.InProgress)?.let { ui.value = it.copy(timeUp = true) } }
            every { oneShotEvents } returns told.asFlow()
        }
        // The loading never comes to rest.
        compose.mainClock.autoAdvance = false
        compose.setContent {
            CompositionLocalProvider(
                LocalHapticManager provides mockk(relaxed = true),
                LocalAppSnackbarController provides (snackbar ?: rememberAppSnackbarController()),
                LocalDeviceType provides DeviceType.Phone,
                LocalIsOnline provides true,
                LocalIsTestEnvironment provides true,
                LocalSheetDismissControl provides control,
            ) {
                CompositionLocalProvider(LocalDensity provides Density(LocalDensity.current.density, fontScale)) {
                    BicoccaTheme(dark = false) {
                        Box(Modifier.width(width)) { QuizDetailPage(quizId = 50, courseId = 3, viewModel = viewModel) }
                    }
                }
            }
        }
        compose.mainClock.advanceTimeBy(1_000)
        return viewModel
    }

    private fun mayClose(state: AttemptUiState): Boolean {
        show(state)
        val loading = ApplicationProvider.getApplicationContext<Context>().getString(R.string.elearning_quiz_loading_attempt)
        compose.onAllNodesWithText(loading).onFirst().assertIsDisplayed()
        assertThat(control.gesturesEnabled).isEqualTo(control.confirmDismiss())
        return control.confirmDismiss()
    }

    @Test
    fun `the student may walk away while an attempt is opened again`() {
        assertThat(mayClose(AttemptUiState.Resuming)).isTrue()
    }

    @Test
    fun `an attempt that opens while the sheet slides away asks before it closes`() {
        assertThat(mayClose(AttemptUiState.Resuming)).isTrue()
        val question = AttemptQuestion(
            slot = 1, type = "shortanswer", pageIndex = 0, html = "<div class=\"formulation\"><div class=\"qtext\">?</div></div>",
            state = "todo", mark = null, maxMark = 1.0, flagged = false, sequenceCheck = "1",
        )
        ui.value = AttemptUiState.InProgress(AttemptId(7), AttemptPage(AttemptId(7), 0, null, listOf(question)), emptyList(), flagged = emptySet())
        compose.mainClock.advanceTimeBy(2_000)
        assertThat(control.confirmDismiss()).isFalse()
        compose.mainClock.advanceTimeBy(2_000)
        val title = ApplicationProvider.getApplicationContext<Context>().getString(R.string.elearning_quiz_confirm_close_title)
        compose.onNodeWithText(title).assertIsDisplayed()
    }

    @Test
    fun `an attempt that is just being started keeps the sheet open`() {
        assertThat(mayClose(AttemptUiState.Loading)).isFalse()
    }

    @Test
    fun `an attempt that only waits to be submitted can be submitted, also when the quiz has closed`() {
        val viewModel = show(AttemptUiState.Idle, listed = AttemptState.Overdue)
        val submit = ApplicationProvider.getApplicationContext<Context>().getString(R.string.elearning_quiz_submit_attempt)
        compose.onNodeWithTag(QuizDetailTestTags.PRIMARY_ACTION).assertIsEnabled().assertTextContains(submit).performClick()
        verify { viewModel.submitOverdue(AttemptId(7)) }
    }

    @Test
    fun `a tap in the list of attempts submits nothing by itself`() {
        val viewModel = show(AttemptUiState.Idle, listed = AttemptState.Overdue)
        compose.onNodeWithTag(QuizDetailTestTags.HISTORY_ACTION).performClick()
        compose.mainClock.advanceTimeBy(2_000)
        compose.onNodeWithTag(QuizDetailTestTags.attempt(7)).performClick()
        verify { viewModel.resumeAttempt(AttemptId(7)) }
        verify(exactly = 0) { viewModel.submitOverdue(any()) }
    }

    @Test
    fun `both buttons show their whole label, however large the letters`() {
        show(AttemptUiState.Idle, listed = AttemptState.Finished, hasClosed = false)
        val context = ApplicationProvider.getApplicationContext<Context>()
        val labels = listOf(R.string.elearning_quiz_attempts_exhausted, R.string.elearning_quiz_history).map(context::getString)
        // In between, the pair may stand either way as long as nothing is cut.
        for ((letters, wide, sideBySide) in listOf(
            Triple(1f, 411.dp, true), Triple(1f, 360.dp, true), Triple(1.3f, 360.dp, null), Triple(1.6f, 411.dp, null), Triple(2f, 320.dp, false),
        )) {
            fontScale = letters
            width = wide
            compose.mainClock.advanceTimeBy(1_000)
            for (label in labels) {
                val layouts = mutableListOf<TextLayoutResult>()
                compose.onNodeWithText(label, useUnmergedTree = true).assertIsDisplayed()
                    .performSemanticsAction(SemanticsActions.GetTextLayoutResult) { it(layouts) }
                val lines = layouts.single()
                val last = lines.lineCount - 1
                val shown = "$label at $letters on $wide"
                // The overflow flags are also set for a label that fits.
                assertWithMessage("$shown, up to its last letter").that(lines.getLineEnd(last)).isEqualTo(label.length)
                assertWithMessage("$shown, height").that(lines.getLineBottom(last)).isAtMost(lines.size.height + 1f)
                assertWithMessage("$shown, width").that((0..last).maxOf { lines.getLineRight(it) - lines.getLineLeft(it) }).isAtMost(lines.size.width + 1f)
                if (sideBySide == true || ' ' !in label) assertWithMessage("$shown, lines").that(lines.lineCount).isEqualTo(1)
            }
            val (primary, history) = listOf(QuizDetailTestTags.PRIMARY_ACTION, QuizDetailTestTags.HISTORY_ACTION)
                .map { compose.onNodeWithTag(it).assertIsDisplayed().getUnclippedBoundsInRoot() }
            assertWithMessage("side by side at $letters on $wide").that(primary.top == history.top).isEqualTo(sideBySide ?: (primary.top == history.top))
        }
    }

    @Test
    fun `an attempt that only waits to be submitted says so, with the button that does it`() {
        val viewModel = show(AttemptUiState.Overdue(AttemptId(7)), listed = AttemptState.Overdue)
        val context = ApplicationProvider.getApplicationContext<Context>()
        compose.onAllNodesWithText(context.getString(R.string.elearning_quiz_overdue_body)).onFirst().assertIsDisplayed()
        verify(exactly = 0) { viewModel.submitOverdue(any()) }
        compose.onAllNodesWithText(context.getString(R.string.elearning_quiz_submit_attempt)).onFirst().performClick()
        verify { viewModel.submitOverdue(AttemptId(7)) }
        assertThat(control.confirmDismiss()).isTrue()
    }

    /** Lets [seconds] go by, for E-Learning and for the page. */
    private fun pass(seconds: Long) = repeat(seconds.toInt()) {
        now = now.plusSeconds(1)
        compose.mainClock.advanceTimeBy(1_000)
    }

    private fun press(label: Int) {
        compose.onNodeWithText(context.getString(label)).performClick()
        compose.mainClock.advanceTimeBy(1_500)
    }

    private fun question() = AttemptQuestion(
        slot = 1, type = "shortanswer", pageIndex = 0, html = "<div class=\"formulation\"><div class=\"qtext\">?</div></div>",
        state = "todo", mark = null, maxMark = 1.0, flagged = false, sequenceCheck = "1",
    )

    /** An attempt on the screen that ends in [seconds]. */
    private fun answering(seconds: Long) = AttemptUiState.InProgress(
        AttemptId(7), AttemptPage(AttemptId(7), 0, null, listOf(question()), endsAt = now.plusSeconds(seconds)), emptyList(), flagged = emptySet(),
    )

    private fun assertSays(vararg parts: String) {
        val text = parts.joinToString(" ")
        assertWithMessage(text).that(compose.onAllNodesWithText(text).fetchSemanticsNodes()).hasSize(1)
    }

    @Test
    fun `starting says first how long the attempt lasts, and who submits it at the end`() {
        val submitted = "Il tempo scorre anche se esci; allo scadere il tentativo viene consegnato."
        val unsubmitted = "Il tempo scorre anche se esci: in quel caso, allo scadere, il tentativo non viene consegnato da solo."
        var quiz by mutableStateOf<Quiz?>(null)
        val viewModel = show(AttemptUiState.Idle, listed = AttemptState.Finished, quizIs = { also { quiz = it } }, hasClosed = false, attempts = emptyList())
        val flow = viewModel.quiz as MutableStateFlow<Loadable<Quiz>>
        val base = quiz!!.copy(maxAttempts = null, overdueHandling = OverdueHandling.AutoSubmit)
        val timed = base.copy(timeLimitSeconds = 1_800)
        for ((case, says) in listOf(
            timed.copy(timeClose = now.plusSeconds(600)) to "Hai 10 minuti. $submitted",
            timed.copy(timeLimitSeconds = 5_400, timeClose = now.plusSeconds(9_000)) to "Hai 90 minuti. $submitted",
            timed to "Hai 30 minuti. $submitted",
            timed.copy(timeClose = now.plusSeconds(119)) to "Hai 1 minuto. $submitted",
            timed.copy(timeClose = now.plusSeconds(45)) to "Hai 45 secondi. $submitted",
            base.copy(timeClose = now.plusSeconds(1_200)) to "Hai 20 minuti. $submitted",
            base.copy(timeClose = now.plusSeconds(90_000)) to
                "Il tentativo conta tra quelli usati. Finché non lo consegni, puoi uscire e riprenderlo.",
            timed.copy(maxAttempts = 2, overdueHandling = OverdueHandling.GracePeriod) to "È il tentativo 1 di 2. Hai 30 minuti. $unsubmitted",
            timed.copy(overdueHandling = OverdueHandling.AutoAbandon) to "Hai 30 minuti. $unsubmitted",
            timed.copy(overdueHandling = null) to
                "Hai 30 minuti. Il tempo scorre anche se esci: in quel caso, allo scadere, il tentativo potrebbe non venire consegnato da solo.",
        )) {
            flow.value = Loadable.Loaded(case)
            compose.mainClock.advanceTimeBy(100)
            compose.onNodeWithTag(QuizDetailTestTags.PRIMARY_ACTION).performClick()
            compose.mainClock.advanceTimeBy(1_500)
            assertSays(says)
            verify(exactly = 0) { viewModel.onStartAttempt() }
            press(R.string.common_cancel)
        }
        compose.onNodeWithTag(QuizDetailTestTags.PRIMARY_ACTION).performClick()
        compose.mainClock.advanceTimeBy(1_500)
        press(R.string.elearning_quiz_start_attempt)
        verify(exactly = 1) { viewModel.onStartAttempt() }
    }

    @Test
    fun `the time it names runs down with the quiz, and it goes as that closes`() {
        val viewModel = show(AttemptUiState.Idle, listed = AttemptState.Finished, hasClosed = false, attempts = emptyList(), quizIs = {
            copy(timeLimitSeconds = 1_800, timeClose = now.plusSeconds(125), overdueHandling = OverdueHandling.AutoSubmit)
        })
        fun says(time: String) = assertSays("È il tentativo 1 di 1.", "Hai $time. Il tempo scorre anche se esci; allo scadere il tentativo viene consegnato.")
        compose.onNodeWithTag(QuizDetailTestTags.PRIMARY_ACTION).performClick()
        compose.mainClock.advanceTimeBy(1_500)
        says("2 minuti")
        pass(10)
        says("1 minuto")
        pass(75)
        says("40 secondi")
        pass(39)
        says("1 secondo")
        pass(3)
        compose.onNodeWithTag(QuizDetailTestTags.CONFIRM_START).assertDoesNotExist()
        compose.onNodeWithTag(QuizDetailTestTags.PRIMARY_ACTION).assertTextContains(context.getString(R.string.elearning_quiz_closed))
        verify(exactly = 0) { viewModel.onStartAttempt() }
    }

    @Test
    fun `leaving says how long there is left, and who submits the attempt then`() {
        val viewModel = show(answering(3_905), listed = AttemptState.InProgress, hasClosed = false, quizIs = {
            copy(timeLimitSeconds = 5_400, overdueHandling = OverdueHandling.AutoSubmit)
        })
        assertThat(control.confirmDismiss()).isFalse()
        compose.mainClock.advanceTimeBy(1_500)
        assertSays("Le risposte sono salvate, ma il tempo scorre: tra 1 ora e 5 minuti il tentativo viene consegnato.")
        val flow = viewModel.quiz as MutableStateFlow<Loadable<Quiz>>
        flow.value = Loadable.Loaded((flow.value as Loadable.Loaded).value.copy(overdueHandling = OverdueHandling.AutoAbandon))
        pass(3_845)
        assertSays("Le risposte sono salvate, ma il tempo scorre: restano 1 minuto. Se esci, allo scadere il tentativo non viene consegnato da solo.")
        flow.value = Loadable.Loaded((flow.value as Loadable.Loaded).value.copy(timeLimitSeconds = null))
        ui.value = answering(90_000)
        pass(1)
        assertSays("Il tentativo rimarrà in sospeso e potrai riprenderlo in seguito.")
    }

    @Test
    fun `the student hears what became of the attempt, also that nobody knows`() {
        val snackbar = mockk<AppSnackbarController>(relaxed = true)
        val cause = IOException("no answer")
        show(
            AttemptUiState.Idle, AttemptState.InProgress, snackbar = snackbar,
            told = listOf(QuizDetailOneShotEvent.TimeUp(late = false), QuizDetailOneShotEvent.NotSubmitted, QuizDetailOneShotEvent.Unclear(cause)),
        )
        coVerifyOrder {
            snackbar.showInfo("Tempo scaduto: tentativo consegnato.")
            snackbar.showError("Il tempo per consegnare è finito: il tentativo non è stato consegnato.")
            snackbar.showError("Non sappiamo se il tentativo è stato consegnato. Riapri il quiz per controllare.", cause)
        }
    }

    @Test
    fun `the time runs out also while the student is asked something`() {
        for (asks in listOf(R.string.elearning_quiz_confirm_close_title, R.string.elearning_quiz_confirm_submit_title)) {
            val viewModel = if (::ui.isInitialized) null else show(answering(20), listed = AttemptState.InProgress, hasClosed = false)
            if (viewModel == null) {
                ui.value = answering(20)
                compose.mainClock.advanceTimeBy(1_500)
            }
            if (asks == R.string.elearning_quiz_confirm_close_title) control.confirmDismiss()
            else compose.onNodeWithText(context.getString(R.string.elearning_quiz_submit_attempt)).performClick()
            compose.mainClock.advanceTimeBy(1_500)
            assertSays(context.getString(asks))
            assertThat((ui.value as AttemptUiState.InProgress).timeUp).isFalse()
            pass(21)
            assertThat((ui.value as AttemptUiState.InProgress).timeUp).isTrue()
            compose.mainClock.advanceTimeBy(1_500)
            compose.onAllNodesWithText(context.getString(asks)).assertCountEquals(0)
            assertSays(context.getString(R.string.elearning_quiz_time_up))
        }
    }

    @Test
    fun `an attempt that waits to be submitted names the last moment, where it is known and still ahead`() {
        val shown = ZoneId.systemDefault()
        for ((grace, isNamed) in listOf(600L to true, 60L to false, null to false)) {
            val until = now.minusSeconds(60).plusSeconds(grace ?: 0)
            val text = if (!isNamed) context.getString(R.string.elearning_quiz_overdue_body) else {
                val time = java.time.format.DateTimeFormatter.ofPattern("EEE d MMM, HH:mm", Locale.getDefault()).withZone(shown).format(until)
                "Le risposte salvate restano. Consegna il tentativo entro $time, altrimenti non sarà valutato."
            }
            if (!::ui.isInitialized) quizFlow = show(AttemptUiState.Idle, listed = AttemptState.Overdue).quiz as MutableStateFlow<Loadable<Quiz>>
            ui.value = AttemptUiState.Idle
            quizFlow.value = Loadable.Loaded((quizFlow.value as Loadable.Loaded).value.copy(gracePeriodSeconds = grace))
            compose.mainClock.advanceTimeBy(1_500)
            assertSays(text)
            ui.value = AttemptUiState.Overdue(AttemptId(7))
            compose.mainClock.advanceTimeBy(1_500)
            assertSays(text)
        }
    }

    private lateinit var quizFlow: MutableStateFlow<Loadable<Quiz>>

    @Test
    fun `the notice about an ended attempt claims only what is sure`() {
        val sure = listOf(EndedAnswer(1, "1", "one"))
        val open = listOf(EndedAnswer(2, "2", "two"))
        val newer = listOf(EndedAnswer(3, "3", "three"))
        val context = ApplicationProvider.getApplicationContext<Context>()
        fun attempt(
            missing: List<EndedAnswer>,
            unsure: List<EndedAnswer>,
            replaced: List<EndedAnswer>,
            waiting: List<EndedAnswer> = emptyList(),
        ) = EndedAttempt(AccountId("acc-1"), AttemptId(7), "Quiz", missing, unsure, replaced, emptyList(), waiting)
        var shown by mutableStateOf(attempt(sure, emptyList(), emptyList()))
        compose.setContent {
            CompositionLocalProvider(LocalHapticManager provides mockk(relaxed = true)) {
                BicoccaTheme(dark = false) { EndedAnswersContent(shown, onSeen = {}) }
            }
        }
        for ((attempt, title) in listOf(
            attempt(sure, emptyList(), newer) to R.string.elearning_quiz_ended_title,
            attempt(sure, open, emptyList()) to R.string.elearning_quiz_ended_title,
            attempt(emptyList(), open, newer) to R.string.elearning_quiz_ended_title_unsure,
            attempt(emptyList(), emptyList(), newer) to R.string.elearning_quiz_ended_title_unsure,
            attempt(emptyList(), emptyList(), newer, waiting = open) to R.string.elearning_quiz_ended_title,
        )) {
            shown = attempt
            compose.waitForIdle()
            compose.onNodeWithText(context.getString(title)).assertIsDisplayed()
            compose.onAllNodesWithText(context.getString(R.string.elearning_quiz_ended_missing)).assertCountEquals(attempt.missing.size)
            compose.onAllNodesWithText(context.getString(R.string.elearning_quiz_ended_unsure)).assertCountEquals(attempt.unsure.size)
            compose.onAllNodesWithText(context.getString(R.string.elearning_quiz_hidden_waiting)).assertCountEquals(attempt.waiting.size)
        }
    }
}
