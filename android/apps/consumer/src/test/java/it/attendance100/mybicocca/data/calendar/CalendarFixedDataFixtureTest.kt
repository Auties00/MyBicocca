package it.attendance100.mybicocca.data.calendar

import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import it.attendance100.mybicocca.data.calendar.ics.IcsZones
import it.attendance100.mybicocca.domain.model.calendar.CalendarColorKey
import it.attendance100.mybicocca.testing.Fixtures
import kotlinx.serialization.Serializable
import org.junit.Test
import java.time.ZoneId

/** The tables the core embeds, against the fixture files the web app embeds them from too. */
class CalendarFixedDataFixtureTest {

    @Serializable
    private data class Swatch(val accent: String)

    @Serializable
    private data class Themes(val light: Swatch)

    @Serializable
    private data class PoolEntry(val key: String, val index: Int, val cssName: String, val android: Themes)

    @Serializable
    private data class Snap(val hex: String, val key: String?)

    @Serializable
    private data class ColorName(val value: String, val key: String?)

    @Serializable
    private data class Colors(val pool: List<PoolEntry>, val snap: List<Snap>, val colorNames: List<ColorName>)

    private val colors = Fixtures.decode<Colors>("calendar/colors.json")

    @Test
    fun `colour keys follow the pool, with their file names and accents`() {
        assertThat(CalendarColorKey.entries.map { it.key }).isEqualTo(colors.pool.map { it.key })
        for (entry in colors.pool) {
            val key = CalendarColorKey.fromKey(entry.key)!!
            assertThat(key.poolIndex).isEqualTo(entry.index)
            assertThat(CalendarColors.cssName(key)).isEqualTo(entry.cssName)
            assertThat("#FF" + CalendarColors.hex(key).removePrefix("#")).isEqualTo(entry.android.light.accent)
        }
    }

    @Test
    fun `an Apple colour snaps to the nearest key`() {
        for (snap in colors.snap) {
            assertWithMessage(snap.hex).that(CalendarColors.nearest(snap.hex)?.key).isEqualTo(snap.key)
        }
        assertThat(CalendarColors.nearest("teal")).isNull()
    }

    @Test
    fun `a COLOR name matches a key or a CSS name`() {
        for (name in colors.colorNames) {
            assertWithMessage(name.value).that(CalendarColors.fromName(name.value)?.key).isEqualTo(name.key)
        }
    }

    @Test
    fun `Windows zone names map as the fixture has them, to zones Java knows`() {
        val zones = Fixtures.decode<Map<String, String>>("calendar/windows-zones.json")
        assertThat(IcsZones.WINDOWS).isEqualTo(zones)
        // "UTC" is an IANA name as well, and that reading comes first.
        for ((windows, iana) in zones - "UTC") {
            assertWithMessage(windows).that(IcsZones.resolve(windows)).isEqualTo(ZoneId.of(iana))
        }
        assertThat(IcsZones.resolve("Europe/Rome")).isEqualTo(ZoneId.of("Europe/Rome"))
        assertThat(IcsZones.resolve("Mars/Olympus_Mons")).isNull()
    }
}
