package it.attendance100.mybicocca.ui.component.feedback

import android.content.Context
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.test.core.app.ApplicationProvider
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.domain.model.sync.SavedData
import it.attendance100.mybicocca.domain.model.sync.SavedDataShown
import it.attendance100.mybicocca.ui.theme.BicoccaTheme
import it.attendance100.mybicocca.ui.theme.LocalIsOnline
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.time.Instant

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "it")
class SavedDataNoticeTest {

    @get:Rule
    val compose = createComposeRule()

    private val unavailable =
        ApplicationProvider.getApplicationContext<Context>().getString(R.string.service_unavailable)

    private fun show(shown: Map<SavedData, SavedDataShown>, online: Boolean = true) = compose.setContent {
        CompositionLocalProvider(LocalSavedDataShown provides shown, LocalIsOnline provides online) {
            BicoccaTheme(dark = false) { SavedDataNotice(SavedData.INVOICES) }
        }
    }

    private fun twoHoursOld(noAnswer: Boolean) =
        SavedDataShown(Instant.now(AppClock.clock).minusSeconds(2 * 60 * 60 + 60), noAnswer)

    @Test
    fun `an outage is named with the age of what is shown`() {
        show(mapOf(SavedData.INVOICES to twoHoursOld(noAnswer = true)))

        compose.onNodeWithText(unavailable).assertIsDisplayed()
        compose.onNodeWithText("Aggiornato", substring = true).assertIsDisplayed()
    }

    @Test
    fun `a refused sign-in is not called an outage`() {
        show(mapOf(SavedData.INVOICES to twoHoursOld(noAnswer = false)))

        compose.onNodeWithText(unavailable).assertDoesNotExist()
        compose.onNodeWithText("Aggiornato", substring = true).assertIsDisplayed()
    }

    @Test
    fun `without a network only the age is told`() {
        show(mapOf(SavedData.INVOICES to twoHoursOld(noAnswer = true)), online = false)

        compose.onNodeWithText(unavailable).assertDoesNotExist()
        compose.onNodeWithText("Aggiornato", substring = true).assertIsDisplayed()
    }

    @Test
    fun `an outage is named also when nobody knows how old the data is`() {
        show(mapOf(SavedData.INVOICES to SavedDataShown(readAt = null, noAnswer = true)))

        compose.onNodeWithText(unavailable).assertIsDisplayed()
        compose.onNodeWithText("Aggiornato", substring = true).assertDoesNotExist()
    }

    @Test
    fun `another kind's trouble shows nothing here`() {
        show(mapOf(SavedData.EXAM_CALLS to twoHoursOld(noAnswer = true)))

        compose.onNodeWithText("Aggiornato", substring = true).assertDoesNotExist()
    }
}
