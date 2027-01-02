package it.attendance100.mybicocca.domain.usecase.calendar

import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.CalendarColorKey
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.CalendarScope
import it.attendance100.mybicocca.domain.model.calendar.ExportedFile
import it.attendance100.mybicocca.domain.model.calendar.calendarId
import it.attendance100.mybicocca.domain.repository.CalendarExporter
import it.attendance100.mybicocca.domain.repository.CalendarRepository
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.first
import java.time.LocalDate
import java.time.YearMonth
import javax.inject.Inject

/** A source of a folder to export, under the name and colour it is shown with. */
data class ExportCalendar(val id: CalendarId, val name: String, val colorKey: CalendarColorKey?)

/**
 * The events of some sources over a stretch of days.
 *
 * @property failedMonths The months whose events could not be brought up to date; what the device
 *   already had of them is still in [events].
 */
data class UniversityEvents(val events: List<CalendarEvent>, val failedMonths: List<YearMonth>)

/** Makes the iCalendar files of an export: a snapshot of the lessons and exams of chosen folders. */
class ExportCalendarsUseCase @Inject constructor(
    private val calendars: CalendarRepository,
    private val exporter: CalendarExporter,
) {
    /**
     * The events of [ids] on [days], brought up to date month by month first, a few months at a
     * time so a semester does not flood EasyStaff. A month that fails keeps what the device has.
     */
    suspend fun universityEvents(
        accountId: AccountId,
        days: ClosedRange<LocalDate>,
        ids: Set<CalendarId>,
    ): UniversityEvents {
        val scopes: List<CalendarScope> = ids.mapNotNull { it.scope }.distinct()
        val months = generateSequence(YearMonth.from(days.start)) { it.plusMonths(1) }
            .takeWhile { it <= YearMonth.from(days.endInclusive) }
            .toList()
        val failed = mutableListOf<YearMonth>()
        val events = mutableListOf<CalendarEvent>()
        months.chunked(PARALLEL_MONTHS).forEach { batch ->
            val results = coroutineScope {
                batch.map { month ->
                    async {
                        val refreshed = try {
                            calendars.refreshMonth(accountId, month, scopes)
                            true
                        } catch (e: CancellationException) {
                            throw e
                        } catch (_: Exception) {
                            false
                        }
                        val stored = (calendars.observeMonth(accountId, month).first() as? Loadable.Loaded)?.value.orEmpty()
                        Triple(month, refreshed, stored)
                    }
                }.awaitAll()
            }
            results.forEach { (month, refreshed, stored) ->
                if (!refreshed) failed += month
                events += stored.filter { it.calendarId in ids && it.date in days }
            }
        }
        return UniversityEvents(events, failed)
    }

    /**
     * One iCalendar file per source, each with its name and colour, or with [singleName] one file
     * of them all, each event once.
     */
    fun ics(
        chosen: List<ExportCalendar>,
        events: List<CalendarEvent>,
        examStart: String,
        singleName: String? = null,
    ): List<ExportedFile> {
        if (singleName != null && chosen.size > 1) {
            val ids = chosen.map { it.id }.toSet()
            return listOf(exporter.snapshot(singleName, null, events.filter { it.calendarId in ids }.distinctBy { it.id }, examStart))
        }
        return distinctNames(
            chosen.map { calendar ->
                exporter.snapshot(calendar.name, calendar.colorKey, events.filter { it.calendarId == calendar.id }, examStart)
            },
        )
    }

    /**
     * Numbers a file whose name another one has already, "Lezioni.ics" then "Lezioni (2).ics":
     * shared together they would overwrite each other in the cache.
     */
    private fun distinctNames(files: List<ExportedFile>): List<ExportedFile> {
        val taken = mutableSetOf<String>()
        return files.map { file ->
            val stem = file.fileName.substringBeforeLast('.')
            val extension = file.fileName.removePrefix(stem)
            var name = file.fileName
            var copy = 2
            while (!taken.add(name.lowercase())) name = "$stem (${copy++})$extension"
            if (name == file.fileName) file else ExportedFile(name, file.mimeType, file.bytes)
        }
    }

    private companion object {
        const val PARALLEL_MONTHS = 3
    }
}
