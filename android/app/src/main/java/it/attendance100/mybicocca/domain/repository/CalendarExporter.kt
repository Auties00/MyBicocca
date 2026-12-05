package it.attendance100.mybicocca.domain.repository

import it.attendance100.mybicocca.domain.model.calendar.CalendarColorKey
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.calendar.ExportedFile

/** Writes the calendar's events as files other calendar apps read. */
interface CalendarExporter {
    /**
     * An iCalendar file named [name] holding a snapshot of [events]: each exam fills its day, its
     * start time worded by [examStart] (`{time}` stands for it) in the notes.
     */
    fun snapshot(name: String, colorKey: CalendarColorKey?, events: List<CalendarEvent>, examStart: String): ExportedFile
}
