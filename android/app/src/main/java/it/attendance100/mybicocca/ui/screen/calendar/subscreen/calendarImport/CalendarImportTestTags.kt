package it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendarImport

import it.attendance100.mybicocca.domain.model.calendar.CalendarId

/** Stable test tags for the calendar import. */
object CalendarImportTestTags {
    const val PAGE = "calendar_import"
    const val ACTIONS = "calendar_import_actions"
    const val KEEP_DUPLICATES = "calendar_import_keep_duplicates"
    const val TARGET_NEW = "calendar_import_target_new"
    const val NAME_FIELD = "calendar_import_name"
    const val MODE_RESTORE = "calendar_import_mode_restore"
    const val MODE_COPY = "calendar_import_mode_copy"

    fun file(name: String) = "calendar_import_file_$name"

    fun remove(name: String) = "calendar_import_remove_$name"

    fun target(id: CalendarId) = "calendar_import_target_${id.value}"
}
