package it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertTextContains
import androidx.test.core.app.ApplicationProvider
import android.content.Context
import com.google.common.truth.Truth.assertThat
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
import it.attendance100.mybicocca.domain.model.elearning.quiz.AttemptState
import it.attendance100.mybicocca.domain.model.elearning.quiz.Quiz
import it.attendance100.mybicocca.domain.model.elearning.quiz.QuizAttempt
import it.attendance100.mybicocca.domain.model.elearning.quiz.QuizId
import it.attendance100.mybicocca.ui.component.feedback.LocalAppSnackbarController
import it.attendance100.mybicocca.ui.component.feedback.rememberAppSnackbarController
import it.attendance100.mybicocca.ui.component.modal.LocalSheetDismissControl
import it.attendance100.mybicocca.ui.component.modal.SheetDismissControl
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail.state.AttemptUiState
import it.attendance100.mybicocca.ui.theme.BicoccaTheme
import it.attendance100.mybicocca.ui.theme.LocalIsOnline
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.emptyFlow
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.time.Instant

/** When the quiz sheet may be closed while it waits for E-Learning, and what it offers for an open attempt. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "it-w411dp-h891dp-420dpi")
class QuizSheetTest {

    @get:Rule
    val compose = createComposeRule()

    private val control = SheetDismissControl {}

    /** The sheet with an attempt that [listed] says is still open or not, in a quiz that has closed. */
    private fun show(state: AttemptUiState, listed: AttemptState? = null): QuizDetailViewModel {
        val quizId = QuizId(50)
        val ended = Instant.now().minusSeconds(60)
        val viewModel: QuizDetailViewModel = mockk(relaxed = true) {
            every { quiz } returns MutableStateFlow(
                if (listed == null) Loadable.NotYetLoaded
                else Loadable.Loaded(Quiz(quizId, CourseId(3), 9, "Quiz", null, null, ended, null, null, null, null, 1.0, 1.0, null, null, null)),
            )
            every { attempts } returns MutableStateFlow(
                if (listed == null) Loadable.NotYetLoaded
                else Loadable.Loaded(listOf(QuizAttempt(AttemptId(7), quizId, 1, 1, listed, null, ended.minusSeconds(600), null, null, null, false))),
            )
            every { bestGrade } returns MutableStateFlow(Loadable.NotYetLoaded)
            every { attemptUi } returns MutableStateFlow(state)
            every { oneShotEvents } returns emptyFlow()
        }
        // The loading never comes to rest.
        compose.mainClock.autoAdvance = false
        compose.setContent {
            CompositionLocalProvider(
                LocalHapticManager provides mockk(relaxed = true),
                LocalAppSnackbarController provides rememberAppSnackbarController(),
                LocalDeviceType provides DeviceType.Phone,
                LocalIsOnline provides true,
                LocalIsTestEnvironment provides true,
                LocalSheetDismissControl provides control,
            ) {
                BicoccaTheme(dark = false) { QuizDetailPage(quizId = 50, courseId = 3, viewModel = viewModel) }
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
    fun `an attempt that only waits to be submitted says so, with the button that does it`() {
        val viewModel = show(AttemptUiState.Overdue(AttemptId(7)), listed = AttemptState.Overdue)
        val context = ApplicationProvider.getApplicationContext<Context>()
        compose.onAllNodesWithText(context.getString(R.string.elearning_quiz_overdue_body)).onFirst().assertIsDisplayed()
        verify(exactly = 0) { viewModel.submitOverdue(any()) }
        compose.onAllNodesWithText(context.getString(R.string.elearning_quiz_submit_attempt)).onFirst().performClick()
        verify { viewModel.submitOverdue(AttemptId(7)) }
        assertThat(control.confirmDismiss()).isTrue()
    }

    @Test
    fun `the notice about an ended attempt claims only what is sure`() {
        val sure = listOf(EndedAnswer(1, "1", "one"))
        val open = listOf(EndedAnswer(2, "2", "two"))
        val newer = listOf(EndedAnswer(3, "3", "three"))
        val context = ApplicationProvider.getApplicationContext<Context>()
        fun attempt(missing: List<EndedAnswer>, unsure: List<EndedAnswer>, replaced: List<EndedAnswer>) =
            EndedAttempt(AccountId("acc-1"), AttemptId(7), "Quiz", missing, unsure, replaced, emptyList())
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
        )) {
            shown = attempt
            compose.waitForIdle()
            compose.onNodeWithText(context.getString(title)).assertIsDisplayed()
            compose.onAllNodesWithText(context.getString(R.string.elearning_quiz_ended_missing)).assertCountEquals(attempt.missing.size)
            compose.onAllNodesWithText(context.getString(R.string.elearning_quiz_ended_unsure)).assertCountEquals(attempt.unsure.size)
        }
    }
}
