package it.attendance100.mybicocca.data.calendar

import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.data.calendar.ics.IcsWriter
import it.attendance100.mybicocca.domain.model.calendar.CalendarColorKey
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.calendar.ExportedFile
import it.attendance100.mybicocca.domain.repository.CalendarExporter
import java.time.Instant
import javax.inject.Inject

/** Snapshots as `.ics` files, named after the calendar with the characters file systems refuse replaced. */
class IcsCalendarExporter @Inject constructor() : CalendarExporter {

    override fun snapshot(name: String, colorKey: CalendarColorKey?, events: List<CalendarEvent>, examStart: String): ExportedFile {
        val text = IcsWriter.snapshot(name, colorKey, events, examStart, Instant.now(AppClock.clock))
        return ExportedFile(fileName(name), ExportedFile.ICS_MIME_TYPE, text.toByteArray(Charsets.UTF_8))
    }

    private fun fileName(name: String): String {
        val stem = name.replace(UNSAFE, "_").trim().trim('.').ifEmpty { DEFAULT_NAME }
        return "$stem.ics"
    }

    private companion object {
        val UNSAFE = Regex("""[\\/:*?"<>|\u0000-\u001f]""")
        const val DEFAULT_NAME = "MyBicocca"
    }
}
