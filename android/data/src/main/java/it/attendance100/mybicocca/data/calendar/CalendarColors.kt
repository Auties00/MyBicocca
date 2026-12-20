package it.attendance100.mybicocca.data.calendar

import it.attendance100.mybicocca.domain.model.calendar.CalendarColorKey

/**
 * How calendar colours travel in iCalendar files: an RFC 7986 CSS colour name in COLOR, and the
 * light accent as #RRGGBB in X-APPLE-CALENDAR-COLOR. The accents are the light event palette's.
 */
object CalendarColors {

    private class Interop(val cssName: String, val rgb: Int)

    private val HEX = Regex("""#?([0-9a-fA-F]{6})(?:[0-9a-fA-F]{2})?""")

    private val interop = mapOf(
        CalendarColorKey.ORANGE to Interop("orange", 0xEA580C),
        CalendarColorKey.AMBER to Interop("goldenrod", 0xD97706),
        CalendarColorKey.YELLOW to Interop("yellow", 0xCA8A04),
        CalendarColorKey.LIME to Interop("lime", 0x65A30D),
        CalendarColorKey.GREEN to Interop("green", 0x16A34A),
        CalendarColorKey.TEAL to Interop("teal", 0x0D9488),
        CalendarColorKey.CYAN to Interop("cyan", 0x0891B2),
        CalendarColorKey.SKY to Interop("deepskyblue", 0x0284C7),
        CalendarColorKey.BLUE to Interop("blue", 0x2563EB),
        CalendarColorKey.INDIGO to Interop("indigo", 0x4F46E5),
        CalendarColorKey.VIOLET to Interop("violet", 0x7C3AED),
        CalendarColorKey.PURPLE to Interop("purple", 0x9333EA),
        CalendarColorKey.FUCHSIA to Interop("fuchsia", 0xC026D3),
        CalendarColorKey.PINK to Interop("pink", 0xDB2777),
        CalendarColorKey.STONE to Interop("dimgray", 0x57534E),
        CalendarColorKey.ZINC to Interop("slategray", 0x52525B),
    )

    fun cssName(key: CalendarColorKey): String = interop.getValue(key).cssName

    /** The light accent as "#RRGGBB". */
    fun hex(key: CalendarColorKey): String = "#%06X".format(interop.getValue(key).rgb)

    /** A COLOR value that names one of the app's colours, by key or CSS name; null for any other. */
    fun fromName(value: String): CalendarColorKey? {
        val name = value.trim()
        return CalendarColorKey.entries.firstOrNull {
            it.key.equals(name, ignoreCase = true) || cssName(it).equals(name, ignoreCase = true)
        }
    }

    /**
     * The app colour nearest to "#RRGGBB" or "#RRGGBBAA" by RGB distance, the lower one on a tie;
     * null when the value is not such a colour. Alpha is ignored.
     */
    fun nearest(hex: String): CalendarColorKey? {
        val digits = HEX.matchEntire(hex.trim())?.groupValues?.get(1) ?: return null
        val rgb = digits.toInt(16)
        return CalendarColorKey.entries.minBy { distance(rgb, interop.getValue(it).rgb) }
    }

    private fun distance(a: Int, b: Int): Int {
        val red = (a shr 16 and 0xFF) - (b shr 16 and 0xFF)
        val green = (a shr 8 and 0xFF) - (b shr 8 and 0xFF)
        val blue = (a and 0xFF) - (b and 0xFF)
        return red * red + green * green + blue * blue
    }
}
