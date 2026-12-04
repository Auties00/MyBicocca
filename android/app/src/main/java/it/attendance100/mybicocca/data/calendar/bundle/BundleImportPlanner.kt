package it.attendance100.mybicocca.data.calendar.bundle

import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.CalendarColorKey
import it.attendance100.mybicocca.domain.model.calendar.CalendarFolder
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.CalendarKind
import it.attendance100.mybicocca.domain.model.calendar.CalendarOrigin
import it.attendance100.mybicocca.domain.model.calendar.CalendarSettings
import it.attendance100.mybicocca.domain.model.calendar.UserCalendar
import it.attendance100.mybicocca.domain.model.calendar.UserEventSeries
import java.time.Instant
import java.util.UUID

/** Everything an account has stored, deleted records included. */
data class AccountCalendars(
    val folders: List<CalendarFolder> = emptyList(),
    val calendars: List<UserCalendar> = emptyList(),
    val settings: List<CalendarSettings> = emptyList(),
    val events: List<UserEventSeries> = emptyList(),
)

/**
 * The rows importing a bundle writes, each replacing the stored row with the same id.
 *
 * @property skipped Records left alone: older than the stored copy, deleted in a copied file, or
 *   belonging to a calendar the account does not have.
 */
data class BundleImport(
    val folders: List<CalendarFolder>,
    val calendars: List<UserCalendar>,
    val settings: List<CalendarSettings>,
    val events: List<UserEventSeries>,
    val skipped: Int,
)

/** Plans restoring a backup bundle into an account, or importing a bundle as a copy. */
class BundleImportPlanner(private val newId: () -> String = { UUID.randomUUID().toString() }) {

    /**
     * Merges [bundle] by id: a record replaces the stored one only when its updatedAt is later,
     * deletes included.
     *
     * @param applySystemSettings Whether the university calendars take the file's colours and
     *   visibility.
     */
    fun restore(accountId: AccountId, bundle: CalendarBundle, stored: AccountCalendars, applySystemSettings: Boolean): BundleImport {
        var skipped = 0
        fun <T> newer(record: T, current: T?, updatedAt: (T) -> Instant): Boolean =
            (current == null || updatedAt(record) > updatedAt(current)).also { if (!it) skipped++ }

        val storedFolders = stored.folders.associateBy { it.id }
        val folders = bundle.folders.map { it.toDomain(accountId) }.filter { newer(it, storedFolders[it.id]) { f -> f.updatedAt } }

        val storedCalendars = stored.calendars.associateBy { it.id }
        val calendars = bundle.calendars.map { it.toDomain(accountId) }
            .filter { !it.id.isSystem && newer(it, storedCalendars[it.id]) { c -> c.updatedAt } }
        val calendarIds = stored.calendars.mapTo(mutableSetOf()) { it.id } + bundle.calendars.map { CalendarId(it.id) }
        val folderIds = stored.folders.mapTo(mutableSetOf()) { it.id } + bundle.folders.map { it.id }

        val storedSettings = stored.settings.associateBy { it.calendarId }
        val settings = bundle.settings.map { it.toDomain(accountId) }.filter { row ->
            val known = if (row.calendarId.isSystem) applySystemSettings else row.calendarId in calendarIds
            if (!known) skipped++
            known && newer(row, storedSettings[row.calendarId]) { s -> s.updatedAt }
        }.map { if (it.folderId != null && it.folderId !in folderIds) it.copy(folderId = null) else it }

        val storedEvents = stored.events.associateBy { it.id }
        val events = bundle.events.map { it.toDomain(accountId) }.filter { event ->
            val known = !event.calendarId.isSystem && event.calendarId in calendarIds
            if (!known) skipped++
            known && newer(event, storedEvents[event.id]) { e -> e.updatedAt }
        }
        return BundleImport(folders, calendars, settings, events, skipped)
    }

    /**
     * Imports [bundle] as new calendars with fresh ids, the way a friend's file is read, so nothing
     * stored is overwritten. A folder with the same name as a stored one is reused, a calendar named
     * like a stored one gets " (2)", deleted records are left out, and university calendar settings
     * are never applied. Each copied calendar is visible, keeps the sender's colour or takes the
     * least used one, and goes after the student's own. A changed occurrence whose series did not
     * come along is left out.
     */
    fun copy(accountId: AccountId, bundle: CalendarBundle, stored: AccountCalendars, fileName: String?, now: Instant): BundleImport {
        var skipped = 0
        val liveFolders = stored.folders.filter { it.deletedAt == null }
        var nextFolderOrder = (liveFolders.maxOfOrNull { it.sortOrder } ?: -1) + 1
        val folderIds = mutableMapOf<String, String>()
        val folders = mutableListOf<CalendarFolder>()
        for (record in bundle.folders) {
            if (record.deletedAt != null) {
                skipped++
                continue
            }
            val reused = (liveFolders + folders).firstOrNull { it.name.trim().equals(record.name.trim(), ignoreCase = true) }
            if (reused != null) {
                folderIds[record.id] = reused.id
                continue
            }
            val folder = record.toDomain(accountId).copy(id = newId(), sortOrder = nextFolderOrder++, createdAt = now, updatedAt = now)
            folderIds[record.id] = folder.id
            folders += folder
        }

        val takenNames = stored.calendars.filter { it.deletedAt == null }.mapTo(mutableSetOf()) { it.name.trim().lowercase() }
        val calendarIds = mutableMapOf<String, CalendarId>()
        val calendars = mutableListOf<UserCalendar>()
        for (record in bundle.calendars) {
            if (record.deletedAt != null || CalendarId(record.id).isSystem) {
                skipped++
                continue
            }
            val name = freeName(record.name.trim(), takenNames)
            takenNames += name.lowercase()
            val calendar = record.toDomain(accountId).copy(
                id = CalendarId(newId()),
                kind = CalendarKind.IMPORTED,
                name = name,
                ownerId = null,
                origin = CalendarOrigin(
                    fileName = fileName,
                    icsName = record.name,
                    prodId = record.origin?.prodId,
                    copiedFrom = record.id,
                    importedAt = now,
                ),
                createdAt = now,
                updatedAt = now,
                deletedAt = null,
            )
            calendarIds[record.id] = calendar.id
            calendars += calendar
        }

        var nextCalendarOrder = (stored.settings.filter { !it.calendarId.isSystem }.maxOfOrNull { it.sortOrder } ?: -1) + 1
        val usedColors = stored.settings.mapTo(mutableListOf()) { it.colorKey }
        val settings = calendarIds.map { (sentId, calendarId) ->
            val sent = bundle.settings.firstOrNull { it.calendarId == sentId }
            val colorKey = CalendarColorKey.fromKey(sent?.colorKey) ?: CalendarColorKey.nextFree(usedColors)
            usedColors += colorKey
            CalendarSettings(
                accountId = accountId,
                calendarId = calendarId,
                colorKey = colorKey,
                visible = true,
                folderId = sent?.folderId?.let(folderIds::get),
                sortOrder = nextCalendarOrder++,
                updatedAt = now,
            )
        }
        skipped += bundle.settings.count { it.calendarId !in calendarIds }

        val copied = bundle.events.filter { it.deletedAt == null && it.calendarId in calendarIds }
        val eventIds = copied.associate { it.id to newId() }
        val events = copied.mapNotNull { record ->
            val seriesId = record.seriesId?.let { eventIds[it] ?: return@mapNotNull null }
            record.toDomain(accountId).copy(
                id = eventIds.getValue(record.id),
                calendarId = calendarIds.getValue(record.calendarId),
                seriesId = seriesId,
                createdAt = now,
                updatedAt = now,
            )
        }
        skipped += bundle.events.size - events.size
        return BundleImport(folders, calendars, settings, events, skipped)
    }

    private fun freeName(name: String, taken: Set<String>): String {
        if (name.lowercase() !in taken) return name
        return generateSequence(2) { it + 1 }.map { "$name ($it)" }.first { it.lowercase() !in taken }
    }
}
