package it.attendance100.mybicocca.domain.model.calendar

/**
 * A calendar colour, stored and exchanged by name so files and devices agree on it. The order is
 * the event palette's pool order: [ordinal] is the swatch index on Android and on the web.
 */
enum class CalendarColorKey(val key: String) {
    ORANGE("orange"),
    AMBER("amber"),
    YELLOW("yellow"),
    LIME("lime"),
    GREEN("green"),
    TEAL("teal"),
    CYAN("cyan"),
    SKY("sky"),
    BLUE("blue"),
    INDIGO("indigo"),
    VIOLET("violet"),
    PURPLE("purple"),
    FUCHSIA("fuchsia"),
    PINK("pink"),
    STONE("stone"),
    ZINC("zinc"),
    ;

    val poolIndex: Int get() = ordinal

    companion object {
        /** The colour stored under [key]; null for a missing or unknown name, which means the default. */
        fun fromKey(key: String?): CalendarColorKey? = entries.firstOrNull { it.key == key }

        /** The first colour no calendar uses yet, or the least used one once all are taken. */
        fun nextFree(used: Iterable<CalendarColorKey?>): CalendarColorKey {
            val counts = used.filterNotNull().groupingBy { it }.eachCount()
            return entries.minBy { counts[it] ?: 0 }
        }
    }
}
