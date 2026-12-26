package it.attendance100.mybicocca.ui.screen.account.signin

import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import com.google.common.truth.Truth.assertThat
import io.mockk.mockk
import it.attendance100.mybicocca.core.os.LocalHapticManager
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.domain.model.account.AccountService.ELEARNING
import it.attendance100.mybicocca.domain.model.account.AccountService.ESSE3
import it.attendance100.mybicocca.domain.model.account.EndedAccess
import it.attendance100.mybicocca.domain.model.account.SignInFailure
import it.attendance100.mybicocca.ui.theme.BicoccaTheme
import it.attendance100.mybicocca.ui.theme.LocalIsOnline
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** What the window "Accedi di nuovo" and its bar say, case by case. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "it-w411dp-h891dp-420dpi")
class SignInAgainPagesTest {

    @get:Rule
    val compose = createComposeRule()

    private val context = ApplicationProvider.getApplicationContext<Context>()
    private fun text(id: Int, vararg args: Any) = compose.onNodeWithText(context.getString(id, *args))

    private fun show(online: Boolean = true, content: @Composable () -> Unit) {
        compose.setContent {
            CompositionLocalProvider(LocalIsOnline provides online, LocalHapticManager provides mockk(relaxed = true)) { BicoccaTheme(dark = false) { content() } }
        }
        compose.waitForIdle()
    }

    private fun window(state: SignInAgainUiState, online: Boolean = true, onSignIn: () -> Unit = {}, onLater: () -> Unit = {}) =
        show(online) { SignInAgainContent(state, onPassword = {}, onSignIn = onSignIn, onLater = onLater) }

    private val esse3 = SignInAgainUiState(username = "ada@example.invalid", ended = EndedAccess(setOf(ESSE3)), steps = 1)
    private val elearning = esse3.copy(ended = EndedAccess(setOf(ELEARNING)))

    @Test
    fun a_refused_password_asks_for_the_new_one() {
        var asked = 0
        window(esse3.copy(password = "nuova"), onSignIn = { asked++ })
        text(R.string.sign_in_again_title).assertIsDisplayed()
        text(R.string.sign_in_again_esse3_body).assertIsDisplayed()
        text(R.string.sign_in_again_step, 1, 1).assertDoesNotExist()
        text(R.string.sign_in_again_action).performClick()
        assertThat(asked).isEqualTo(1)
    }

    @Test
    fun without_a_password_there_is_nothing_to_send() {
        window(esse3)
        text(R.string.sign_in_again_action).assertIsNotEnabled()
        text(R.string.sign_in_again_later).assertIsEnabled()
    }

    @Test
    fun offline_nothing_is_sent() {
        window(esse3.copy(password = "nuova"), online = false)
        text(R.string.sign_in_again_action).assertIsNotEnabled()
    }

    @Test
    fun a_password_that_was_never_saved_isn_t_called_refused() {
        window(esse3.copy(ended = EndedAccess(setOf(ESSE3), passwordSaved = false)))
        text(R.string.sign_in_again_esse3_stopped).assertIsDisplayed()
        text(R.string.sign_in_again_esse3_body).assertDoesNotExist()
    }

    @Test
    fun both_ended_show_their_step() {
        window(esse3.copy(ended = EndedAccess(setOf(ESSE3, ELEARNING)), steps = 2))
        text(R.string.sign_in_again_step, 1, 2).assertIsDisplayed()
        compose.onNodeWithTag(SignInAgainTestTags.PASSWORD).assertIsDisplayed()
    }

    @Test
    fun e_learning_needs_no_password() {
        var later = 0
        window(elearning, onLater = { later++ })
        text(R.string.sign_in_again_elearning_body).assertIsDisplayed()
        compose.onNodeWithTag(SignInAgainTestTags.PASSWORD).assertDoesNotExist()
        text(R.string.sign_in_again_action).assertIsEnabled()
        text(R.string.sign_in_again_later).performClick()
        assertThat(later).isEqualTo(1)
    }

    @Test
    fun an_outage_is_not_called_a_wrong_password() {
        window(esse3.copy(password = "nuova", error = SignInAgainError.Failed(ESSE3, SignInFailure.Unknown)))
        text(R.string.sign_in_again_esse3_unavailable).assertIsDisplayed()
        text(R.string.sign_in_again_esse3_wrong_password).assertDoesNotExist()
    }

    @Test
    fun a_wrong_password_says_so() {
        window(esse3.copy(password = "nuova", error = SignInAgainError.Failed(ESSE3, SignInFailure.BadCredentials)))
        text(R.string.sign_in_again_esse3_wrong_password).assertIsDisplayed()
    }

    @Test
    fun the_bar_names_what_no_longer_updates() {
        var opened = 0
        show { SignInAgainBarContent(EndedAccess(setOf(ESSE3, ELEARNING)), onSignIn = { opened++ }) }
        text(R.string.sign_in_again_both_stopped).assertIsDisplayed()
        text(R.string.sign_in_again_action).performClick()
        assertThat(opened).isEqualTo(1)
    }
}
