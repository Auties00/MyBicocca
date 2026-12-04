package it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars

import it.attendance100.mybicocca.domain.model.calendar.CalendarColorKey
import it.attendance100.mybicocca.domain.model.calendar.CalendarId

/** Stable test tags for the Calendari sheet and its editors. */
object CalendarsTestTags {
    const val LIST = "calendars_list"
    const val ACTIONS = "calendars_actions"
    const val MANAGE_COURSES = "calendars_manage_courses"
    const val OWN_EMPTY = "calendars_own_empty"

    const val EDITOR = "calendars_editor"
    const val NAME_FIELD = "calendars_name_field"
    const val COLOR_DEFAULT = "calendars_color_default"
    const val SAVE = "calendars_save"
    const val DELETE = "calendars_delete"
    const val SAVE_ERROR = "calendars_save_error"

    const val FOLDER_EDITOR = "calendars_folder_editor"

    const val CONFIRM_DELETE = "calendars_confirm_delete"
    const val CONFIRM_DISCARD = "calendars_confirm_discard"

    fun calendar(id: CalendarId) = "calendars_calendar_${id.value}"
    fun calendarSwitch(id: CalendarId) = "calendars_calendar_switch_${id.value}"
    fun folder(id: String) = "calendars_folder_$id"
    fun folderSwitch(id: String) = "calendars_folder_switch_$id"
    fun folderEdit(id: String) = "calendars_folder_edit_$id"
    fun color(key: CalendarColorKey) = "calendars_color_${key.key}"
    fun folderOption(id: String?) = "calendars_folder_option_${id ?: "none"}"
    fun member(id: CalendarId) = "calendars_member_${id.value}"
    fun transfer(index: Int) = "calendars_transfer_$index"
}
