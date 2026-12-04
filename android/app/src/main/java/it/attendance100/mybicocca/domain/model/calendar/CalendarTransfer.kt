package it.attendance100.mybicocca.domain.model.calendar

import java.time.LocalDate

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
