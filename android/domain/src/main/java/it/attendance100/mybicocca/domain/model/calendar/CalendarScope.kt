package it.attendance100.mybicocca.domain.model.calendar

import it.attendance100.mybicocca.domain.model.career.CareerId

/**
 * Where an event comes from in the calendar's groups, and the key its cache is kept under.
 *
 * A career's lessons, bookings and Moodle deadlines are under [Career]; the lessons and public exam
 * dates of an external calendar the student added or imported under [External]; appointments,
 * library seats and deadlines of courses no career claims under [Account].
 */
sealed interface CalendarScope {
    val key: String

    data class Career(val careerId: CareerId) : CalendarScope {
        override val key: String get() = "$CAREER_PREFIX${careerId.value}"
    }

    /**
     * An external calendar (followed programme or shared calendar imported from a link).
     * Persisted under the `"folder:"` prefix so existing Room rows keep working with zero migration.
     */
    data class External(val calendarId: String) : CalendarScope {
        override val key: String get() = "$PREFIX$calendarId"

        companion object {
            const val PREFIX = "folder:"
        }
    }

    data object Account : CalendarScope {
        override val key: String get() = ACCOUNT_KEY
    }

    companion object {
        private const val CAREER_PREFIX = "career:"
        private const val ACCOUNT_KEY = "account"

        /** The scope stored under [key]; null for a key no scope writes. */
        fun parse(key: String): CalendarScope? = when {
            key == ACCOUNT_KEY -> Account
            key.startsWith(CAREER_PREFIX) -> key.removePrefix(CAREER_PREFIX).toLongOrNull()?.let { Career(CareerId(it)) }
            key.startsWith(External.PREFIX) -> key.removePrefix(External.PREFIX).takeIf { it.isNotEmpty() }?.let(::External)
            else -> null
        }
    }
}
