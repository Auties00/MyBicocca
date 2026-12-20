package it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component

import com.google.common.truth.Truth.assertThat
import org.junit.Test

/** Coverage for where a swipe on the dish carousel lands. */
class MensaCarouselFlingTest {

    @Test
    fun `a normal swipe moves one dish, however long the finger travelled`() {
        assertThat(carouselTargetPage(start = 4, position = 4.3f, velocity = 900f)).isEqualTo(5)
        assertThat(carouselTargetPage(start = 4, position = 5.2f, velocity = 1_500f)).isEqualTo(5)
        assertThat(carouselTargetPage(start = 4, position = 2.8f, velocity = -2_000f)).isEqualTo(3)
    }

    @Test
    fun `a slow release needs a quarter of a dish`() {
        assertThat(carouselTargetPage(start = 4, position = 4.2f, velocity = 0f)).isEqualTo(4)
        assertThat(carouselTargetPage(start = 4, position = 4.3f, velocity = 0f)).isEqualTo(5)
    }

    @Test
    fun `a fast flick passes more dishes the faster it is, up to six`() {
        assertThat(carouselTargetPage(start = 10, position = 10.5f, velocity = 2_700f)).isEqualTo(12)
        assertThat(carouselTargetPage(start = 10, position = 10.5f, velocity = 4_000f)).isEqualTo(13)
        assertThat(carouselTargetPage(start = 10, position = 9.5f, velocity = -20_000f)).isEqualTo(4)
    }

    @Test
    fun `a far drag stops where the finger left it`() {
        assertThat(carouselTargetPage(start = 4, position = 6.1f, velocity = 0f)).isEqualTo(6)
        assertThat(carouselTargetPage(start = 4, position = 6.1f, velocity = 800f)).isEqualTo(7)
    }

    @Test
    fun `swiping back before lifting undoes the swipe`() {
        assertThat(carouselTargetPage(start = 4, position = 4.6f, velocity = -900f)).isEqualTo(4)
    }
}
