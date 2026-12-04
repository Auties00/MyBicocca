package it.attendance100.mybicocca.ui.screen.calendar.subscreen.eventEditor

import it.attendance100.mybicocca.domain.model.calendar.CalendarId

/** Stable test tags for the event editor and the pages over a personal event. */
object EventEditorTestTags {
    const val EDITOR = "event_editor"
    const val TITLE_FIELD = "event_editor_title"
    const val ALL_DAY = "event_editor_all_day"
    const val START_DATE = "event_editor_start_date"
    const val START_TIME = "event_editor_start_time"
    const val END_DATE = "event_editor_end_date"
    const val END_TIME = "event_editor_end_time"
    const val UNTIL = "event_editor_until"
    const val COUNT = "event_editor_count"
    const val LOCATION = "event_editor_location"
    const val NOTES = "event_editor_notes"
    const val PERSONAL_NEW = "event_editor_personal_new"
    const val NO_COURSE = "event_editor_no_course"
    const val SCOPE = "event_scope"
    const val SCOPE_ONLY = "event_scope_only"
    const val SCOPE_ALL = "event_scope_all"
    const val CONFIRM_DISCARD = "event_confirm_discard"

    fun calendar(id: CalendarId) = "event_editor_calendar_${id.value}"
    fun repeat(preset: RepeatPreset) = "event_editor_repeat_${preset.name.lowercase()}"
    fun repeatEnd(end: RepeatEnd) = "event_editor_ends_${end.name.lowercase()}"
    fun course(activityCode: String) = "event_editor_course_$activityCode"
}
