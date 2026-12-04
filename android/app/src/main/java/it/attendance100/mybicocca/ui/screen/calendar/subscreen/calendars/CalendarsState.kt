package it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars

import it.attendance100.mybicocca.domain.model.calendar.CalendarCatalog
import it.attendance100.mybicocca.domain.model.calendar.CalendarColorKey
import it.attendance100.mybicocca.domain.model.calendar.CalendarFolder
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.CatalogCalendar
import it.attendance100.mybicocca.domain.model.calendar.FolderVisibility

/** The longest name a calendar or folder takes, as on the web. */
const val CALENDAR_NAME_MAX = 60

enum class NameProblem { Required, TooLong }

fun nameProblem(name: String): NameProblem? {
    val trimmed = name.trim()
    return when {
        trimmed.isEmpty() -> NameProblem.Required
        trimmed.length > CALENDAR_NAME_MAX -> NameProblem.TooLong
        else -> null
    }
}

/**
 * How the Calendari sheet groups the catalog: the university's calendars, then the student's
 * folders, then their calendars outside any folder. A folder can hold calendars of either kind.
 */
sealed interface CalendarSection {
    val key: String
    val calendars: List<CatalogCalendar>

    data class University(override val calendars: List<CatalogCalendar>) : CalendarSection {
        override val key: String get() = "university"
    }

    data class Folder(
        val folder: CalendarFolder,
        override val calendars: List<CatalogCalendar>,
        val visibility: FolderVisibility,
    ) : CalendarSection {
        override val key: String get() = "folder-${folder.id}"
    }

    /** The student's calendars in no folder; empty when they have none at all yet. */
    data class Other(override val calendars: List<CatalogCalendar>) : CalendarSection {
        override val key: String get() = "other"
    }
}

/**
 * The sections of [catalog]. Folders are always listed, empty ones too; the university section only
 * when something is left in it. The student's own section is listed when it has calendars, and
 * also, empty, when they have no calendar of their own yet, to say where those will go.
 */
fun calendarSections(catalog: CalendarCatalog): List<CalendarSection> = buildList {
    if (catalog.unfiledSystem.isNotEmpty()) add(CalendarSection.University(catalog.unfiledSystem))
    catalog.folders.forEach { folder ->
        add(CalendarSection.Folder(folder, catalog.calendarsIn(folder.id), catalog.visibility(folder.id)))
    }
    val ownUnfiled = catalog.unfiledUser
    if (ownUnfiled.isNotEmpty() || catalog.calendars.none { it is CatalogCalendar.User }) {
        add(CalendarSection.Other(ownUnfiled))
    }
}

/** What the calendar editor changes: the name of a calendar of the student's, and how any looks. */
data class CalendarDraft(
    val name: String,
    val colorKey: CalendarColorKey?,
    val folderId: String?,
) {
    fun sameAs(other: CalendarDraft): Boolean =
        name.trim() == other.name.trim() && colorKey == other.colorKey && folderId == other.folderId
}

/**
 * The open calendar editor.
 *
 * @property session The editor page it belongs to, so coming back to that page keeps the edits.
 * @property calendarId The calendar edited; null while creating one.
 * @property initial What the editor opened with: leaving asks first once [draft] differs from it.
 * @property saveError Why the last save did not go through; cleared by the next edit or save.
 */
data class CalendarEditorState(
    val session: String,
    val calendarId: CalendarId?,
    val nameEditable: Boolean,
    val recolorable: Boolean,
    val initial: CalendarDraft,
    val draft: CalendarDraft,
    val saving: Boolean = false,
    val saveError: Throwable? = null,
) {
    val isNew: Boolean get() = calendarId == null

    val nameProblem: NameProblem? get() = if (nameEditable) nameProblem(draft.name) else null

    val dirty: Boolean get() = !draft.sameAs(initial)

    val canSave: Boolean get() = !saving && nameProblem == null && (isNew || dirty)
}

/** What the folder editor changes: its name, and which calendars are in it, in catalog order. */
data class FolderDraft(
    val name: String,
    val members: List<CalendarId>,
) {
    fun sameAs(other: FolderDraft): Boolean =
        name.trim() == other.name.trim() && members.toSet() == other.members.toSet()
}

/** The open folder editor; see [CalendarEditorState]. A null [folderId] creates a folder. */
data class FolderEditorState(
    val session: String,
    val folderId: String?,
    val initial: FolderDraft,
    val draft: FolderDraft,
    val saving: Boolean = false,
    val saveError: Throwable? = null,
) {
    val isNew: Boolean get() = folderId == null

    val nameProblem: NameProblem? get() = nameProblem(draft.name)

    val dirty: Boolean get() = !draft.sameAs(initial)

    val canSave: Boolean get() = !saving && nameProblem == null && (isNew || dirty)
}
