package it.attendance100.mybicocca.ui.screen.profile.component

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorManager
import android.provider.Settings
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.test.core.app.ApplicationProvider
import io.mockk.mockk
import it.attendance100.mybicocca.core.os.LocalHapticManager
import it.attendance100.mybicocca.ui.theme.BicoccaTheme
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowSensor

/** Whether the card's face follows the phone's tilt, with and without animations. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class StudentCardTiltTest {

    @get:Rule
    val compose = createComposeRule()

    private fun tiltListeners(animatorScale: Float): Int {
        val context = ApplicationProvider.getApplicationContext<Context>()
        Settings.Global.putFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, animatorScale)
        val sensors = shadowOf(context.getSystemService(Context.SENSOR_SERVICE) as SensorManager)
        sensors.addSensor(ShadowSensor.newInstance(Sensor.TYPE_ROTATION_VECTOR))
        compose.setContent {
            CompositionLocalProvider(LocalHapticManager provides mockk(relaxed = true)) {
                BicoccaTheme(dark = false) {
                    StudentCard(account = null, career = null, photoFile = null)
                }
            }
        }
        compose.waitForIdle()
        return sensors.listeners.size
    }

    @Test
    fun `follows the tilt`() = assertEquals(1, tiltListeners(animatorScale = 1f))

    @Test
    fun `stands still without animations`() = assertEquals(0, tiltListeners(animatorScale = 0f))
}
