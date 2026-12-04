package it.attendance100.mybicocca.domain.model.calendar

import it.attendance100.mybicocca.domain.model.account.AccountId
import java.time.Instant

/**
 * How one calendar looks to this student, for system and user calendars alike. Kept apart from the
 * calendar's content so a shared calendar can look different to each person who sees it. A
 * calendar with no stored row uses [defaults].
 *
 * @property colorKey The chosen colour; null keeps the calendar's default colour.
 * @property folderId The [CalendarFolder] the calendar is filed in; null when it is in none.
 */
data class CalendarSettings(
    val accountId: AccountId,
    val calendarId: CalendarId,
    val colorKey: CalendarColorKey? = null,
    val visible: Boolean = true,
    val folderId: String? = null,
    val sortOrder: Int = 0,
    val updatedAt: Instant = Instant.EPOCH,
) {
    companion object {
        fun defaults(accountId: AccountId, calendarId: CalendarId) = CalendarSettings(
            accountId = accountId,
            calendarId = calendarId,
            sortOrder = SystemCalendar.of(calendarId)?.defaultSortOrder ?: 0,
        )
    }
}
