package it.attendance100.mybicocca.domain.model.calendar

import it.attendance100.mybicocca.domain.model.account.AccountId
import java.time.Instant

/**
 * A private folder ("cartella") the student files calendars into. Folders are flat, and a calendar
 * is in at most one. Deleting a folder ungroups its calendars and never deletes them.
 */
data class CalendarFolder(
    val accountId: AccountId,
    val id: String,
    val name: String,
    val sortOrder: Int,
    val collapsed: Boolean,
    val createdAt: Instant,
    val updatedAt: Instant,
    val deletedAt: Instant?,
)

/** Whether all, some or none of a folder's calendars are shown. */
enum class FolderVisibility { ALL, SOME, NONE }
