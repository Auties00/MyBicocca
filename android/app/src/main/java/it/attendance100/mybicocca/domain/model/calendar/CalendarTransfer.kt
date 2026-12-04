package it.attendance100.mybicocca.domain.model.calendar

import java.time.Instant
import java.time.LocalDate
import java.time.YearMonth

/** Which part of a repeating series an edit or delete applies to. */
sealed interface SeriesScope {
    /** The whole series ("Tutta la serie"), or the one event when it does not repeat. */
    data object All : SeriesScope

    /**
     * Only the occurrence the series has on [occurrenceDate] ("Solo questo"): the series skips that
     * day, and an edit is kept as a changed occurrence of its own.
     */
    data class Only(val occurrenceDate: LocalDate) : SeriesScope
}

/** The calendar an import creates for the file's events. */
data class NewCalendar(
    val name: String,
    val colorKey: CalendarColorKey?,
    val folderId: String? = null,
)

/** What a `.mybicocca.json` file is made for. */
enum class BundlePurpose {
    /** The student's own data, restored over the same records. */
    BACKUP,

    /** Calendars for someone else, always imported as new copies. */
    SHARE,
}

/** How a bundle is read into the account. */
enum class BundleImportMode {
    /** Merge by id, keeping whichever copy of each record changed last. */
    RESTORE,

    /** Add the calendars as new ones with new ids, leaving everything stored untouched. */
    COPY,
}

/** Why a file could not be read as a bundle. */
enum class BundleRefusal {
    /** A newer app version wrote it. */
    UNSUPPORTED_VERSION,

    NOT_A_BUNDLE,
}

/**
 * What importing a bundle does, or did.
 *
 * @property calendarNames The names of the calendars it writes, as they will be shown.
 * @property unreadable Records of the file that could not be read.
 * @property skipped Records left alone: older than the stored copy, deleted, or pointing at a
 *   calendar the account does not have.
 * @property exportedAt When the file was made; null when it does not say.
 * @property fileCalendarNames The student's calendars the file holds, whatever is written of them.
 * @property fileEvents The events the file holds, a changed occurrence counting with its series.
 */
sealed interface BundlePreview {
    data class Refused(val reason: BundleRefusal) : BundlePreview

    data class Ready(
        val purpose: BundlePurpose,
        val mode: BundleImportMode,
        val calendarNames: List<String>,
        val folders: Int,
        val calendars: Int,
        val settings: Int,
        val events: Int,
        val unreadable: Int,
        val skipped: Int,
        val exportedAt: Instant? = null,
        val fileCalendarNames: List<String> = emptyList(),
        val fileEvents: Int = 0,
    ) : BundlePreview
}

/** A file made for saving or sharing. */
class ExportedFile(val fileName: String, val mimeType: String, val bytes: ByteArray) {
    companion object {
        const val ICS_MIME_TYPE = "text/calendar"
        const val BUNDLE_MIME_TYPE = "application/json"
    }
}

/** The file is over the size an import reads. */
class CalendarFileTooLargeException(val limitBytes: Int) : Exception("Calendar files are limited to $limitBytes bytes")

/** A file picked for import, as read from its provider. */
class CalendarFile(val name: String, val bytes: ByteArray)

/** What a picked file turned out to be. */
enum class CalendarFileKind {
    ICS,
    BUNDLE,

    /** Neither an iCalendar file nor a MyBicocca one. */
    UNKNOWN;

    companion object {
        /**
         * A `.json` name or a file opening with `{` is read as a bundle; a file declaring a
         * VCALENDAR near its start as iCalendar.
         */
        fun of(file: CalendarFile): CalendarFileKind {
            val head = file.bytes.copyOf(minOf(file.bytes.size, ICS_SNIFF_BYTES)).toString(Charsets.UTF_8).removePrefix("\uFEFF")
            return when {
                file.name.endsWith(".json", ignoreCase = true) || head.trimStart().startsWith("{") -> BUNDLE
                head.contains("BEGIN:VCALENDAR", ignoreCase = true) -> ICS
                else -> UNKNOWN
            }
        }

        private const val ICS_SNIFF_BYTES = 4096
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
