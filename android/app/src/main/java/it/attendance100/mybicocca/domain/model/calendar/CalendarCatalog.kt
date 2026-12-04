package it.attendance100.mybicocca.domain.model.calendar

import it.attendance100.mybicocca.domain.model.account.AccountId

/** One calendar of the [CalendarCatalog], with the settings it is shown with. */
sealed interface CatalogCalendar {
    val id: CalendarId
    val settings: CalendarSettings
    val isEditable: Boolean

    /** The colour the student picked and the calendar accepts; null for the default colour. */
    val colorKey: CalendarColorKey?

    val visible: Boolean get() = settings.visible

    data class System(val calendar: SystemCalendar, override val settings: CalendarSettings) : CatalogCalendar {
        override val id: CalendarId get() = calendar.id
        override val isEditable: Boolean get() = false
        override val colorKey: CalendarColorKey? get() = settings.colorKey.takeIf { calendar.recolorable }
    }

    data class User(val calendar: UserCalendar, override val settings: CalendarSettings) : CatalogCalendar {
        override val id: CalendarId get() = calendar.id
        override val isEditable: Boolean get() = calendar.isEditable
        override val colorKey: CalendarColorKey? get() = settings.colorKey
    }
}

/**
 * Every calendar of an account, system and user alike, with its settings resolved, and the
 * folders they are filed in. Deleted calendars and folders are left out, and a calendar filed in a
 * folder that no longer exists counts as unfiled.
 *
 * @property calendars In display order: system calendars, then user ones, each by sort order.
 */
data class CalendarCatalog(
    val calendars: List<CatalogCalendar>,
    val folders: List<CalendarFolder>,
) {
    private val byId: Map<CalendarId, CatalogCalendar> = calendars.associateBy { it.id }

    val hiddenIds: Set<CalendarId> = calendars.filterNot { it.visible }.mapTo(mutableSetOf()) { it.id }

    val anyHidden: Boolean get() = hiddenIds.isNotEmpty()

    operator fun get(id: CalendarId): CatalogCalendar? = byId[id]

    /** Whether events of [id] are shown; a calendar the catalog does not know is shown. */
    fun isVisible(id: CalendarId): Boolean = id !in hiddenIds

    fun calendarsIn(folderId: String): List<CatalogCalendar> = calendars.filter { it.settings.folderId == folderId }

    /** System calendars in no folder, listed under the fixed university header. */
    val unfiledSystem: List<CatalogCalendar.System>
        get() = calendars.filterIsInstance<CatalogCalendar.System>().filter { it.settings.folderId == null }

    /** User calendars in no folder, listed under the "other calendars" header. */
    val unfiledUser: List<CatalogCalendar.User>
        get() = calendars.filterIsInstance<CatalogCalendar.User>().filter { it.settings.folderId == null }

    fun visibility(folderId: String): FolderVisibility {
        val members = calendarsIn(folderId)
        val shown = members.count { it.visible }
        return when {
            members.isEmpty() || shown == members.size -> FolderVisibility.ALL
            shown == 0 -> FolderVisibility.NONE
            else -> FolderVisibility.SOME
        }
    }

    /** The user calendars events can be added to. */
    val writable: List<CatalogCalendar.User>
        get() = calendars.filterIsInstance<CatalogCalendar.User>().filter { it.calendar.canAddEvents }

    companion object {
        fun resolve(
            accountId: AccountId,
            calendars: List<UserCalendar>,
            settings: List<CalendarSettings>,
            folders: List<CalendarFolder>,
        ): CalendarCatalog {
            val liveFolders = folders.filter { it.deletedAt == null }.sortedWith(compareBy({ it.sortOrder }, { it.name }))
            val folderIds = liveFolders.mapTo(mutableSetOf()) { it.id }
            val settingsById = settings.associateBy { it.calendarId }
            fun settingsOf(id: CalendarId): CalendarSettings {
                val stored = settingsById[id] ?: CalendarSettings.defaults(accountId, id)
                return if (stored.folderId != null && stored.folderId !in folderIds) stored.copy(folderId = null) else stored
            }
            val system = SystemCalendar.entries
                .map { CatalogCalendar.System(it, settingsOf(it.id)) }
                .sortedBy { it.settings.sortOrder }
            val user = calendars
                .filter { it.deletedAt == null }
                .map { CatalogCalendar.User(it, settingsOf(it.id)) }
                .sortedWith(compareBy({ it.settings.sortOrder }, { it.calendar.createdAt }, { it.id.value }))
            return CalendarCatalog(system + user, liveFolders)
        }
    }
}
