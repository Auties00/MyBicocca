package it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars

import it.attendance100.mybicocca.domain.model.calendar.CalendarColorKey
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.CalendarScope

/** Stable test tags for the Calendari sheet and its pages. */
object CalendarsTestTags {
    const val LIST = "calendars_list"
    const val ADD = "calendars_add"
    const val ADD_FOLLOW_PROGRAMME = "calendars_add_follow_programme"
    const val ADD_IMPORT = "calendars_add_import"
    const val ACCOUNT_SWITCH_BAR = "calendars_account_switch_bar"
    const val ACCOUNT = "calendars_account"
    const val ACCOUNT_SWITCH = "calendars_account_switch"
    const val MANAGE_COURSES = "calendars_manage_courses"
    const val EXPORT = "calendars_export"

    const val LAYER_EDITOR = "calendars_layer_editor"
    const val COLOR_DEFAULT = "calendars_color_default"
    const val NAME_FIELD = "calendars_name_field"
    const val LABEL_FIELD = "calendars_label_field"
    const val SAVE = "calendars_save"

    const val CONFIRM_DELETE = "calendars_confirm_delete"

    fun accountTab(scope: CalendarScope) = "calendars_tab_${scope.key}"
    fun tile(key: String) = "calendars_tile_$key"
    fun tileSwitch(key: String) = "calendars_tile_switch_$key"
    const val DETAIL = "calendars_detail"
    const val MENU = "calendars_menu"
    const val IMPORT = "calendars_import"
    const val DETAIL_EDIT = "calendars_detail_edit"
    const val DETAIL_SHARE = "calendars_detail_share"
    const val DETAIL_CANCEL = "calendars_detail_cancel"
    const val DETAIL_SWITCH = "calendars_detail_switch"
    fun calendar(id: CalendarId) = "calendars_calendar_${id.value}"
    fun calendarSwitch(id: CalendarId) = "calendars_calendar_switch_${id.value}"
    fun externalCalendar(id: String) = "calendars_external_$id"
    fun groupHeader(scope: CalendarScope) = "calendars_group_header_${scope.key}"
    fun groupSwitch(scope: CalendarScope) = "calendars_group_switch_${scope.key}"
    fun groupMenu(scope: CalendarScope) = "calendars_group_menu_${scope.key}"
    fun color(key: CalendarColorKey) = "calendars_color_${key.key}"
}
