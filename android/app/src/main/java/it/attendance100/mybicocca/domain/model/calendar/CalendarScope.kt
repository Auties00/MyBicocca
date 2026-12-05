package it.attendance100.mybicocca.domain.model.calendar

import it.attendance100.mybicocca.domain.model.career.CareerId

/**
 * Where an event comes from in the calendar's folders, and the key its cache is kept under.
 *
 * A career's lessons, bookings and Moodle deadlines are under [Career]; the lessons and public exam
 * dates of a folder the student made or imported under [Folder]; appointments, library seats and
 * deadlines of courses no career claims under [Account].
 */
sealed interface CalendarScope {
    val key: String

    data class Career(val careerId: CareerId) : CalendarScope {
        override val key: String get() = "$CAREER_PREFIX${careerId.value}"
    }

    data class Folder(val folderId: String) : CalendarScope {
        override val key: String get() = "$FOLDER_PREFIX$folderId"
    }

    data object Account : CalendarScope {
        override val key: String get() = ACCOUNT_KEY
    }

    companion object {
        private const val CAREER_PREFIX = "career:"
        private const val FOLDER_PREFIX = "folder:"
        private const val ACCOUNT_KEY = "account"

        /** The scope stored under [key]; null for a key no scope writes. */
        fun parse(key: String): CalendarScope? = when {
            key == ACCOUNT_KEY -> Account
            key.startsWith(CAREER_PREFIX) -> key.removePrefix(CAREER_PREFIX).toLongOrNull()?.let { Career(CareerId(it)) }
            key.startsWith(FOLDER_PREFIX) -> key.removePrefix(FOLDER_PREFIX).takeIf { it.isNotEmpty() }?.let(::Folder)
            else -> null
        }
    }
}
