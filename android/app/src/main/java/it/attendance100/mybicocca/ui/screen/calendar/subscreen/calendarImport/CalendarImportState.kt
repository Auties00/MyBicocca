package it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendarImport

import it.attendance100.mybicocca.domain.model.calendar.BundleImportMode
import it.attendance100.mybicocca.domain.model.calendar.BundlePreview
import it.attendance100.mybicocca.domain.model.calendar.BundlePurpose
import it.attendance100.mybicocca.domain.model.calendar.BundleRefusal
import it.attendance100.mybicocca.domain.model.calendar.CalendarColorKey
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.calendar.CalendarFile
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.ImportPlan
import it.attendance100.mybicocca.domain.model.calendar.UserEventSeries

/** Why a picked file cannot be imported. */
enum class ImportProblem {
    TOO_LARGE,

    /** Neither an iCalendar file nor a MyBicocca one. */
    NOT_A_CALENDAR,

    /** A MyBicocca file from a newer version of the app. */
    UNSUPPORTED_VERSION,

    /** The file could not be opened, for instance after its app took the permission back. */
    UNREADABLE,
}

/** A picked file and what it holds. */
sealed interface ImportContent {
    data class Ics(val file: CalendarFile) : ImportContent

    data class Bundle(val file: CalendarFile) : ImportContent

    data class Problem(val problem: ImportProblem) : ImportContent
}

/**
 * One file of the import with the choices made for it and what importing it would do.
 *
 * @property target The calendar an iCalendar file goes into; null for a new one.
 * @property newName The name typed for the new calendar; blank for [defaultName].
 * @property plan What the iCalendar file adds and changes; null while it is worked out.
 * @property universityEvents The lessons and exams the file's events are checked against.
 * @property bundle What the MyBicocca file restores or copies; null while it is worked out.
 */
data class ImportFileState(
    val key: String,
    val name: String,
    val content: ImportContent,
    val target: CalendarId? = null,
    val newName: String = "",
    val defaultName: String = "",
    val colorKey: CalendarColorKey? = null,
    val folderId: String? = null,
    val keepDuplicates: Boolean = false,
    val mode: BundleImportMode = BundleImportMode.RESTORE,
    val applySystemSettings: Boolean = true,
    val plan: ImportPlan? = null,
    val universityEvents: List<CalendarEvent> = emptyList(),
    val bundle: BundlePreview? = null,
) {
    val problem: ImportProblem?
        get() = (content as? ImportContent.Problem)?.problem
            ?: when ((bundle as? BundlePreview.Refused)?.reason) {
                null -> null
                BundleRefusal.UNSUPPORTED_VERSION -> ImportProblem.UNSUPPORTED_VERSION
                BundleRefusal.NOT_A_BUNDLE -> ImportProblem.NOT_A_CALENDAR
            }

    /** The events the file writes, a changed occurrence counting with its series. */
    val importedEvents: Int
        get() = when {
            plan != null -> (plan.inserts + plan.updates + if (keepDuplicates) plan.duplicates.map { it.event } else emptyList())
                .count(UserEventSeries::isMain)
            else -> (bundle as? BundlePreview.Ready)?.events ?: 0
        }

    /** Whether importing the file adds or changes anything. */
    val writes: Boolean
        get() = when {
            plan != null -> plan.inserts.isNotEmpty() || plan.updates.isNotEmpty() || (keepDuplicates && plan.duplicates.isNotEmpty())
            else -> (bundle as? BundlePreview.Ready)?.let { it.folders + it.calendars + it.settings + it.events > 0 } == true
        }

    val isBackup: Boolean get() = (bundle as? BundlePreview.Ready)?.purpose == BundlePurpose.BACKUP
}

private val UserEventSeries.isMain: Boolean get() = seriesId == null

/**
 * The open import.
 *
 * @property session The import page it belongs to.
 * @property reading Picked files are being read and checked.
 * @property failed The last import attempt failed; nothing of the file it stopped at was written.
 * @property importedEvents The events of the files already imported, which have left [files].
 */
data class CalendarImportState(
    val session: String,
    val files: List<ImportFileState> = emptyList(),
    val reading: Boolean = false,
    val importing: Boolean = false,
    val failed: Boolean = false,
    val importedEvents: Int = 0,
) {
    val ready: Boolean get() = !reading && !importing && files.any { it.writes }
}
