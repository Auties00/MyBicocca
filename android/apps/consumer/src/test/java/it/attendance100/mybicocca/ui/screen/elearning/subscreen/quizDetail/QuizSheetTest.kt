package it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onFirst
import androidx.test.core.app.ApplicationProvider
import android.content.Context
import com.google.common.truth.Truth.assertThat
import io.mockk.every
import io.mockk.mockk
import it.attendance100.mybicocca.core.os.DeviceType
import it.attendance100.mybicocca.core.os.LocalDeviceType
import it.attendance100.mybicocca.core.os.LocalHapticManager
import it.attendance100.mybicocca.core.os.LocalIsTestEnvironment
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.ui.component.feedback.LocalAppSnackbarController
import it.attendance100.mybicocca.ui.component.feedback.rememberAppSnackbarController
import it.attendance100.mybicocca.ui.component.modal.LocalSheetDismissControl
import it.attendance100.mybicocca.ui.component.modal.SheetDismissControl
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail.state.AttemptUiState
import it.attendance100.mybicocca.ui.theme.BicoccaTheme
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.emptyFlow
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** When the quiz sheet may be closed while it waits for E-Learning. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "it-w411dp-h891dp-420dpi")
class QuizSheetTest {

    @get:Rule
    val compose = createComposeRule()

    private fun mayClose(state: AttemptUiState): Boolean {
        val control = SheetDismissControl {}
        val viewModel: QuizDetailViewModel = mockk(relaxed = true) {
            every { quiz } returns MutableStateFlow(Loadable.NotYetLoaded)
            every { attempts } returns MutableStateFlow(Loadable.NotYetLoaded)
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
                LocalIsTestEnvironment provides true,
                LocalSheetDismissControl provides control,
            ) {
                BicoccaTheme(dark = false) { QuizDetailPage(quizId = 50, courseId = 3, viewModel = viewModel) }
            }
        }
        compose.mainClock.advanceTimeBy(1_000)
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
}
