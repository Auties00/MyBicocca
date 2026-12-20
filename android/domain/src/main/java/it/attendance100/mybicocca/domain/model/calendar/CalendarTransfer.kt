package it.attendance100.mybicocca.domain.model.calendar

import java.time.LocalDate
import java.time.YearMonth

/** A file made for saving or sharing. */
class ExportedFile(val fileName: String, val mimeType: String, val bytes: ByteArray) {
    companion object {
        const val ICS_MIME_TYPE = "text/calendar"
    }
}

/** The days a snapshot of lessons and exams covers, from today. */
enum class SnapshotRange {
    /**
     * To the end of the semester: February's for the first, with its exam session, August's for
     * the second.
     */
    SEMESTER,
    THREE_MONTHS,
    SIX_MONTHS;

    fun datesFrom(today: LocalDate): ClosedRange<LocalDate> {
        val last = when (this) {
            SEMESTER -> {
                val end = when {
                    today.monthValue <= 2 -> YearMonth.of(today.year, 2)
                    today.monthValue <= 8 -> YearMonth.of(today.year, 8)
                    else -> YearMonth.of(today.year + 1, 2)
                }
                end.atEndOfMonth()
            }
            THREE_MONTHS -> today.plusMonths(3).minusDays(1)
            SIX_MONTHS -> today.plusMonths(6).minusDays(1)
        }
        return today..last
    }
}
