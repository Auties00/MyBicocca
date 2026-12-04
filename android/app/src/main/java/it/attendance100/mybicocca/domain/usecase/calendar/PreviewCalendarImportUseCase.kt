package it.attendance100.mybicocca.domain.usecase.calendar

import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.BundleImportMode
import it.attendance100.mybicocca.domain.model.calendar.BundlePreview
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.calendar.CalendarFile
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.EventSource
import it.attendance100.mybicocca.domain.model.calendar.ImportPlan
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.repository.CalendarFileRepository
import it.attendance100.mybicocca.domain.repository.CalendarRepository
import it.attendance100.mybicocca.domain.repository.UserCalendarRepository
import kotlinx.coroutines.flow.first
import java.time.LocalDate
import java.time.YearMonth
import javax.inject.Inject

/**
 * Reads a calendar file and works out what importing it would do, writing nothing: an iCalendar
 * file into a new or an existing calendar, a MyBicocca file restored or copied.
 */
class PreviewCalendarImportUseCase @Inject constructor(
    private val files: CalendarFileRepository,
    private val repository: UserCalendarRepository,
    private val calendars: CalendarRepository,
) {
    /** @see CalendarFileRepository.read */
    suspend fun read(uri: String): CalendarFile = files.read(uri)

    /**
     * @param target An existing user calendar, or null for a new one.
     * @param universityEvents Lessons and exams the file's events may repeat; see [universityEvents].
     * @throws it.attendance100.mybicocca.domain.model.calendar.CalendarFileTooLargeException
     */
    suspend fun ics(
        accountId: AccountId,
        file: CalendarFile,
        target: CalendarId?,
        universityEvents: List<CalendarEvent>,
    ): ImportPlan = repository.previewIcsImport(accountId, file.name, file.bytes, target, universityEvents)

    suspend fun bundle(
        accountId: AccountId,
        file: CalendarFile,
        mode: BundleImportMode,
        applySystemSettings: Boolean,
    ): BundlePreview = repository.previewBundleImport(accountId, file.name, file.bytes, mode, applySystemSettings)

    /**
     * The lessons and exams already on the device on the days of [plan]'s new one-off events, in
     * the half year behind [today] and the year ahead: the university's own iCalendar export,
     * imported again, repeats them under UIDs of its own. Nothing is fetched, so this is quick and
     * best effort.
     */
    suspend fun universityEvents(careerId: CareerId, plan: ImportPlan, today: LocalDate): List<CalendarEvent> {
        val from = today.minusDays(CHECK_BEFORE_DAYS)
        val to = today.plusDays(CHECK_AFTER_DAYS)
        val days = plan.inserts
            .filter { !it.allDay && it.rrule == null && it.startDate in from..to }
            .map { it.startDate }
        val first = days.minOrNull() ?: return emptyList()
        val last = days.maxOrNull() ?: return emptyList()
        val wanted = days.toSet()
        return generateSequence(YearMonth.from(first)) { it.plusMonths(1) }
            .takeWhile { it <= YearMonth.from(last) }
            .toList()
            .flatMap { month -> (calendars.observeMonth(careerId, month).first() as? Loadable.Loaded)?.value.orEmpty() }
            .filter { (it.source == EventSource.LESSON || it.source == EventSource.EXAM) && it.date in wanted }
    }

    private companion object {
        const val CHECK_BEFORE_DAYS = 183L
        const val CHECK_AFTER_DAYS = 366L
    }
}
