package it.attendance100.mybicocca.domain.repository

import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.BundleImportMode
import it.attendance100.mybicocca.domain.model.calendar.BundlePreview
import it.attendance100.mybicocca.domain.model.calendar.BundlePurpose
import it.attendance100.mybicocca.domain.model.calendar.CalendarCatalog
import it.attendance100.mybicocca.domain.model.calendar.CalendarColorKey
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.calendar.CalendarFolder
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.ExportedFile
import it.attendance100.mybicocca.domain.model.calendar.ImportPlan
import it.attendance100.mybicocca.domain.model.calendar.NewCalendar
import it.attendance100.mybicocca.domain.model.calendar.SeriesScope
import it.attendance100.mybicocca.domain.model.calendar.UserCalendar
import it.attendance100.mybicocca.domain.model.calendar.UserEventSeries
import kotlinx.coroutines.flow.Flow
import java.time.LocalDate

/**
 * The student's calendars: the settings of the five university calendars, their own calendars and
 * folders, and the personal events in them. Everything is per account and stays on the device; it
 * goes when the account is removed.
 *
 * Every write goes through here, one at a time. Each one moves the record's updatedAt forward even
 * when the clock has not, and an event's sequence goes up whenever its days, times or repeat rule
 * change, so calendar apps that import it again take the newer copy. Deletes keep the record as a
 * tombstone for 180 days, so backups carry them.
 *
 * University calendars are read-only: they cannot be renamed, deleted or written into, only shown,
 * hidden, coloured and filed.
 */
interface UserCalendarRepository {

    /** Every calendar with its settings, and the folders. Hidden calendars are included. */
    fun observeCatalog(accountId: AccountId): Flow<CalendarCatalog>

    /**
     * The stored events that can have an occurrence in [start]..[end], including those of hidden
     * calendars, plus the changed occurrences of each series returned.
     */
    fun observeSeriesInRange(accountId: AccountId, start: LocalDate, end: LocalDate): Flow<List<UserEventSeries>>

    /** The event, series or changed occurrence with [id]; null when there is none or it was deleted. */
    suspend fun series(accountId: AccountId, id: String): UserEventSeries?

    /** How many events [calendarId] holds, for the delete confirmation. */
    suspend fun eventCount(accountId: AccountId, calendarId: CalendarId): Int

    /**
     * Creates an empty calendar, shown and listed after the student's other calendars.
     *
     * @param colorKey Null for the default colour: each event takes its course's colour.
     */
    suspend fun createCalendar(
        accountId: AccountId,
        name: String,
        colorKey: CalendarColorKey?,
        folderId: String? = null,
    ): UserCalendar

    /** Renames a calendar the student can edit; does nothing for any other. */
    suspend fun updateCalendar(accountId: AccountId, calendarId: CalendarId, name: String, description: String?)

    /** Deletes a user calendar with its events; does nothing for a university one. */
    suspend fun deleteCalendar(accountId: AccountId, calendarId: CalendarId)

    /** Shows or hides calendars; a folder's switch passes all of its calendars. */
    suspend fun setVisible(accountId: AccountId, calendarIds: Collection<CalendarId>, visible: Boolean)

    /** Picks a colour, or the default one with null. Exams keep their colour. */
    suspend fun setColor(accountId: AccountId, calendarId: CalendarId, colorKey: CalendarColorKey?)

    /** Files a calendar in a folder, or in none with null. */
    suspend fun setFolder(accountId: AccountId, calendarId: CalendarId, folderId: String?)

    /** Orders calendars as listed; calendars left out keep their place. */
    suspend fun reorderCalendars(accountId: AccountId, ordered: List<CalendarId>)

    suspend fun createFolder(accountId: AccountId, name: String): CalendarFolder

    suspend fun renameFolder(accountId: AccountId, folderId: String, name: String)

    suspend fun setFolderCollapsed(accountId: AccountId, folderId: String, collapsed: Boolean)

    suspend fun reorderFolders(accountId: AccountId, ordered: List<String>)

    /** Deletes a folder; its calendars stay, in no folder. */
    suspend fun deleteFolder(accountId: AccountId, folderId: String)

    /**
     * Saves an event.
     *
     * With [SeriesScope.All], [series] is stored as given: a new event when its id is new, else the
     * new version of the stored one, whose changed occurrences follow it to another calendar and go
     * away when it stops repeating or no longer falls on their day.
     *
     * With [SeriesScope.Only], [series] carries the id of a repeating series and the new content of
     * its occurrence on that day: the series skips the day and a changed occurrence holds the
     * content. A series that does not repeat is saved as a whole.
     *
     * @return The stored row, with its timestamps, sequence and last day worked out.
     * @throws IllegalArgumentException When the calendar is not one events can be added to, or the
     *   event was deleted meanwhile.
     */
    suspend fun upsertSeries(series: UserEventSeries, scope: SeriesScope = SeriesScope.All): UserEventSeries

    /**
     * Deletes the event [id]. With [SeriesScope.All] a series goes with its changed occurrences,
     * and a changed occurrence goes alone, its day staying skipped. With [SeriesScope.Only] only that
     * day of the series goes.
     *
     * @throws IllegalArgumentException When the event's calendar is read-only.
     */
    suspend fun deleteSeries(accountId: AccountId, id: String, scope: SeriesScope = SeriesScope.All)

    /**
     * Reads an iCalendar file and works out what importing it into [target] would do, writing
     * nothing. Events matching a lesson or exam of [systemEvents] are set aside as duplicates.
     *
     * @param target An existing user calendar, or null for a new one, whose id the plan carries.
     * @throws it.attendance100.mybicocca.domain.model.calendar.CalendarFileTooLargeException
     */
    suspend fun previewIcsImport(
        accountId: AccountId,
        fileName: String,
        bytes: ByteArray,
        target: CalendarId?,
        systemEvents: List<CalendarEvent>,
    ): ImportPlan

    /**
     * Writes [plan] in one transaction, creating the calendar first when [newCalendar] is given.
     * Committing the same plan twice writes the same rows.
     *
     * @param includeDuplicates Whether the events set aside as duplicates are imported too.
     */
    suspend fun commitIcsImport(
        accountId: AccountId,
        plan: ImportPlan,
        newCalendar: NewCalendar?,
        includeDuplicates: Boolean = false,
    ): CalendarId

    /**
     * Reads a `.mybicocca.json` file and works out what importing it in [mode] would do.
     *
     * @param applySystemSettings On a restore, whether the university calendars take the file's
     *   colours, visibility and folders.
     */
    suspend fun previewBundleImport(
        accountId: AccountId,
        fileName: String,
        bytes: ByteArray,
        mode: BundleImportMode,
        applySystemSettings: Boolean = true,
    ): BundlePreview

    /**
     * Imports the file as [previewBundleImport] described it, in one transaction. A calendar the
     * restore leaves deleted takes its events and settings with it, as deleting it here would.
     */
    suspend fun commitBundleImport(
        accountId: AccountId,
        fileName: String,
        bytes: ByteArray,
        mode: BundleImportMode,
        applySystemSettings: Boolean = true,
    ): BundlePreview

    /**
     * One iCalendar file of the user calendars [calendarIds]. A single calendar keeps its name and
     * colour; several are merged into one calendar called [name].
     */
    suspend fun exportIcs(accountId: AccountId, calendarIds: List<CalendarId>, name: String? = null): ExportedFile

    /**
     * One iCalendar file of the event [id] in its calendar's name and colour: a series comes with
     * its changed occurrences, a changed occurrence with its series.
     *
     * @throws IllegalArgumentException When there is no such event.
     */
    suspend fun exportEvent(accountId: AccountId, id: String): ExportedFile

    /**
     * An iCalendar snapshot of university events, as they are now: they keep their ids, and every
     * later export supersedes this one in the calendar app it is imported into.
     *
     * @param examStart Written under every exam, which takes its whole day since Esse3 gives no
     *   duration: the start time, with `{time}` standing for it ("Inizio alle {time}").
     */
    suspend fun exportSnapshot(name: String, colorKey: CalendarColorKey?, events: List<CalendarEvent>, examStart: String): ExportedFile

    /**
     * One iCalendar file called [name] holding the user calendars [calendarIds] and a snapshot of
     * [universityEvents], for a calendar app that should take them all as one calendar.
     *
     * @param examStart As in [exportSnapshot].
     */
    suspend fun exportCombined(
        accountId: AccountId,
        calendarIds: List<CalendarId>,
        universityEvents: List<CalendarEvent>,
        name: String,
        examStart: String,
    ): ExportedFile

    /**
     * A `.mybicocca.json` file. A backup holds everything, deletes of the last 180 days included; a
     * share holds the user calendars [calendarIds] with their events and folders, and no settings of
     * university calendars.
     */
    suspend fun exportBundle(
        accountId: AccountId,
        purpose: BundlePurpose,
        calendarIds: List<CalendarId> = emptyList(),
    ): ExportedFile
}
