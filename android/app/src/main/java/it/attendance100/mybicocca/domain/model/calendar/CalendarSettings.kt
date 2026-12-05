package it.attendance100.mybicocca.domain.model.calendar

import it.attendance100.mybicocca.domain.model.account.AccountId
import java.time.Instant

/**
 * What the student changed about one source of a folder, or about a folder itself. A source or
 * folder with no stored row, or a null field, keeps its default.
 *
 * @property key A [CalendarId] value for a source, a [CalendarScope] key for a folder.
 * @property colorKey The chosen colour; null keeps the source's default colour.
 * @property visible Whether the source shows; null keeps the default.
 * @property collapsed Whether the folder is folded away in Calendari; null keeps the default.
 */
data class CalendarSettings(
    val accountId: AccountId,
    val key: String,
    val colorKey: CalendarColorKey? = null,
    val visible: Boolean? = null,
    val collapsed: Boolean? = null,
    val updatedAt: Instant = Instant.EPOCH,
)
