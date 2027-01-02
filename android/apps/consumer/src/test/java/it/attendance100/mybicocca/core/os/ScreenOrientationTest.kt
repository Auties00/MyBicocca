package it.attendance100.mybicocca.core.os

import com.google.common.truth.Truth.assertThat
import org.junit.Test

/** Coverage for which screens may turn to landscape. */
class ScreenOrientationTest {

    @Test
    fun `phones stay in portrait, whichever way they are held`() {
        assertThat(screenAllowsLandscape(1440, 3120, densityDpi = 560)).isFalse()
        assertThat(screenAllowsLandscape(3120, 1440, densityDpi = 560)).isFalse()
        assertThat(screenAllowsLandscape(1080, 2640, densityDpi = 420)).isFalse()
    }

    @Test
    fun `a foldable turns only while unfolded`() {
        assertThat(screenAllowsLandscape(968, 2376, densityDpi = 420)).isFalse()
        assertThat(screenAllowsLandscape(1856, 2160, densityDpi = 420)).isTrue()
    }

    @Test
    fun `tablets turn`() {
        assertThat(screenAllowsLandscape(1600, 2560, densityDpi = 320)).isTrue()
        assertThat(screenAllowsLandscape(1200, 1920, densityDpi = 320)).isTrue()
    }
}
