package it.attendance100.mybicocca.ui.screen.calendar.theme

import androidx.compose.ui.graphics.toArgb
import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import it.attendance100.mybicocca.testing.Fixtures
import it.attendance100.mybicocca.ui.screen.calendar.ext.colorVariantFor
import kotlinx.serialization.Serializable
import org.junit.Test

/**
 * The palette against `calendar/colors.json`, which the web app's palette test reads too: a colour
 * name or a course title must give the same swatch on the phone and in the browser.
 */
class EventPaletteParityTest {

    @Serializable
    private data class Swatch(val accent: String, val container: String, val onContainer: String, val containerHover: String)

    @Serializable
    private data class Themes(val light: Swatch, val dark: Swatch)

    @Serializable
    private data class PoolEntry(val key: String, val index: Int, val android: Themes)

    @Serializable
    private data class FixedEntry(val android: Themes)

    @Serializable
    private data class TitleHash(val title: String, val id: String, val hash: Int, val index: Int)

    @Serializable
    private data class Colors(
        val pool: List<PoolEntry>,
        val fixed: Map<String, FixedEntry>,
        val titleHash: List<TitleHash>,
    )

    private val colors = Fixtures.decode<Colors>("calendar/colors.json")

    private fun Swatch.argb() = listOf(accent, container, onContainer, containerHover).map { it.removePrefix("#").toLong(16).toInt() }

    private fun EventColorVariant.argb() = listOf(accent, container, onContainer, containerHover).map { it.toArgb() }

    private fun EventPalette.fixed() = mapOf(
        "inProgress" to inProgress,
        "exam" to exam,
        "deadline" to deadline,
        "appointment" to appointment,
        "library" to library,
    )

    @Test
    fun `the pool holds the fixture's swatches in its order, light and dark`() {
        assertThat(colors.pool.map { it.index }).isEqualTo(colors.pool.indices.toList())
        assertThat(LightEventPalette.variants.map { it.argb() })
            .containsExactlyElementsIn(colors.pool.map { it.android.light.argb() }).inOrder()
        assertThat(DarkEventPalette.variants.map { it.argb() })
            .containsExactlyElementsIn(colors.pool.map { it.android.dark.argb() }).inOrder()
    }

    @Test
    fun `the fixed swatches match the fixture`() {
        assertThat(LightEventPalette.fixed().mapValues { it.value.argb() })
            .isEqualTo(colors.fixed.mapValues { it.value.android.light.argb() })
        assertThat(DarkEventPalette.fixed().mapValues { it.value.argb() })
            .isEqualTo(colors.fixed.mapValues { it.value.android.dark.argb() })
    }

    @Test
    fun `a lesson title hashes onto the fixture's pool index`() {
        for (case in colors.titleHash) {
            // The key EventUiExtensions hashes for a lesson: its normalized title, or its id when blank.
            val key = case.title.trim().lowercase().ifBlank { case.id }
            assertWithMessage("hash of \"${case.title}\"").that(key.hashCode()).isEqualTo(case.hash)
            assertWithMessage("swatch of \"${case.title}\"")
                .that(LightEventPalette.colorVariantFor(key))
                .isEqualTo(LightEventPalette.variants[case.index])
        }
    }
}
