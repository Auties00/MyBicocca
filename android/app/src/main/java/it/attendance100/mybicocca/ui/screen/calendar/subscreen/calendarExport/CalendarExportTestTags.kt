package it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendarExport

import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.SnapshotRange

/** Stable test tags for the calendar export. */
object CalendarExportTestTags {
    const val PAGE = "calendar_export"
    const val ACTIONS = "calendar_export_actions"
    const val SINGLE = "calendar_export_single"
    const val SEPARATE = "calendar_export_separate"

    fun format(format: ExportFormat) = "calendar_export_format_${format.name.lowercase()}"

    fun calendar(id: CalendarId) = "calendar_export_calendar_${id.value}"

    fun range(range: SnapshotRange) = "calendar_export_range_${range.name.lowercase()}"
}
