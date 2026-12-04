package it.attendance100.mybicocca.domain.usecase.calendar

import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.BundlePurpose
import it.attendance100.mybicocca.domain.model.calendar.CalendarColorKey
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.EventSource
import it.attendance100.mybicocca.domain.model.calendar.ExportedFile
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.repository.CalendarRepository
import it.attendance100.mybicocca.domain.repository.UserCalendarRepository
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.first
import java.time.LocalDate
import java.time.YearMonth
import javax.inject.Inject

/** A calendar to export, under the name and colour it is shown with. */
data class ExportCalendar(val id: CalendarId, val name: String, val colorKey: CalendarColorKey?)

/**
 * Lessons and exams over a stretch of days.
 *
 * @property failedMonths The months whose events could not be brought up to date; what the device
 *   already had of them is still in [events].
 */
data class UniversityEvents(val events: List<CalendarEvent>, val failedMonths: List<YearMonth>)

/**
 * Makes the files of an export: iCalendar files of the student's calendars and of a snapshot of
 * their lessons and exams, or a MyBicocca file to share or keep as a backup.
 */
class ExportCalendarsUseCase @Inject constructor(
    private val repository: UserCalendarRepository,
    private val calendars: CalendarRepository,
) {
    /**
     * The lessons and exams of [days], brought up to date month by month first, a few months at a
     * time so a semester does not flood EasyStaff. A month that fails keeps what the device has.
     */
    suspend fun universityEvents(
        careerId: CareerId,
        days: ClosedRange<LocalDate>,
        sources: Set<EventSource>,
    ): UniversityEvents {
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
                            calendars.refreshMonth(careerId, month)
                            true
                        } catch (e: CancellationException) {
                            throw e
                        } catch (_: Exception) {
                            false
                        }
                        val stored = (calendars.observeMonth(careerId, month).first() as? Loadable.Loaded)?.value.orEmpty()
                        Triple(month, refreshed, stored)
                    }
                }.awaitAll()
            }
            results.forEach { (month, refreshed, stored) ->
                if (!refreshed) failed += month
                events += stored.filter { it.source in sources && it.date in days }
            }
        }
        return UniversityEvents(events.distinctBy { it.id }, failed)
    }

    /**
     * One iCalendar file per calendar, each with its name and colour, or with [singleName] one file
     * of them all. University calendars take their events from [universityEvents], each exam with
     * its start time worded by [examStart] under it.
     */
    suspend fun ics(
        accountId: AccountId,
        chosen: List<ExportCalendar>,
        universityEvents: List<CalendarEvent>,
        examStart: String,
        singleName: String? = null,
    ): List<ExportedFile> {
        fun eventsOf(id: CalendarId) = universityEvents.filter { CalendarId.system(it.source) == id }
        if (singleName != null && chosen.size > 1) {
            val system = chosen.filter { it.id.isSystem }.flatMap { eventsOf(it.id) }
            return listOf(repository.exportCombined(accountId, chosen.filterNot { it.id.isSystem }.map { it.id }, system, singleName, examStart))
        }
        return distinctNames(
            chosen.map { calendar ->
                if (calendar.id.isSystem) {
                    repository.exportSnapshot(calendar.name, calendar.colorKey, eventsOf(calendar.id), examStart)
                } else {
                    repository.exportIcs(accountId, listOf(calendar.id))
                }
            },
        )
    }

    /**
     * Numbers a file whose name another one has already, "Studio.ics" then "Studio (2).ics": shared
     * together they would overwrite each other in the cache.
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

    /** @see UserCalendarRepository.exportBundle */
    suspend fun bundle(accountId: AccountId, purpose: BundlePurpose, calendarIds: List<CalendarId> = emptyList()): ExportedFile =
        repository.exportBundle(accountId, purpose, calendarIds)

    private companion object {
        const val PARALLEL_MONTHS = 3
    }
}
