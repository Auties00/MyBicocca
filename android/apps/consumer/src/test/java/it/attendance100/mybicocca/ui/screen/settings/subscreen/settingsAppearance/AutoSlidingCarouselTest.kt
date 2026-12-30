package it.attendance100.mybicocca.ui.screen.settings.subscreen.settingsAppearance

import android.content.Context
import android.os.SystemClock
import android.provider.Settings
import androidx.compose.material3.Text
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.test.core.app.ApplicationProvider
import it.attendance100.mybicocca.ui.screen.settings.subscreen.settingsAppearance.component.AutoSlidingCarousel
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowSystemClock
import java.time.Duration

/** Which item the carousel shows once time has passed, with and without animations. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class AutoSlidingCarouselTest {

    @get:Rule
    val compose = createComposeRule()

    private fun open(animatorScale: Float) {
        val context = ApplicationProvider.getApplicationContext<Context>()
        Settings.Global.putFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, animatorScale)
        // The third item's turn by the clock.
        ShadowSystemClock.advanceBy(Duration.ofMillis(5_000 - SystemClock.uptimeMillis() % 8_000 + 8_000))
        compose.mainClock.autoAdvance = false
        compose.setContent { AutoSlidingCarousel(items = listOf("one", "two", "three", "four")) { Text(it) } }
        compose.mainClock.advanceTimeByFrame()
    }

    @Test
    fun `shows the item whose turn it is`() {
        open(animatorScale = 1f)
        compose.onNodeWithText("three").assertIsDisplayed()
    }

    @Test
    fun `stays on the first item without animations`() {
        open(animatorScale = 0f)
        compose.mainClock.advanceTimeBy(10_000)
        compose.onNodeWithText("one").assertIsDisplayed()
    }
}
