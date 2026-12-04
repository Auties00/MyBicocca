package it.attendance100.mybicocca.domain.model.calendar

import it.attendance100.mybicocca.domain.model.account.AccountId
import java.time.Instant

/**
 * A calendar the student owns: created in the app, imported from a file or copied from a friend.
 * Only its content lives here; how it looks to this student is in [CalendarSettings].
 *
 * @property ownerId The server user that owns the calendar; always null until calendars sync, and
 *   null means the signed-in student.
 * @property deletedAt Set when deleted; the row is kept as a tombstone so backups carry the delete.
 */
data class UserCalendar(
    val accountId: AccountId,
    val id: CalendarId,
    val kind: CalendarKind,
    val name: String,
    val description: String?,
    val ownerId: String?,
    val origin: CalendarOrigin?,
    val createdAt: Instant,
    val updatedAt: Instant,
    val deletedAt: Instant?,
) {
    val isEditable: Boolean get() = kind.isEditable

    val canAddEvents: Boolean get() = kind.isEditable
}

/**
 * How a calendar came to be. An open set: a kind this build does not know, written by a newer app,
 * is kept as it is and shown read-only.
 */
@JvmInline
value class CalendarKind(val value: String) {

    val isEditable: Boolean get() = this == LOCAL || this == IMPORTED

    companion object {
        val LOCAL = CalendarKind("LOCAL")
        val IMPORTED = CalendarKind("IMPORTED")
        val SUBSCRIBED = CalendarKind("SUBSCRIBED")
        val SHARED = CalendarKind("SHARED")
        val STUDY_GROUP = CalendarKind("STUDY_GROUP")
    }
}

/**
 * Where an imported or copied calendar came from.
 *
 * @property icsName The calendar's own name inside the file, which the student may have renamed.
 * @property copiedFrom The id the calendar had in the shared file it was copied from.
 */
data class CalendarOrigin(
    val fileName: String?,
    val icsName: String?,
    val prodId: String?,
    val copiedFrom: String?,
    val importedAt: Instant?,
)
