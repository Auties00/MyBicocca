package it.attendance100.mybicocca.domain.model.calendar

import it.attendance100.mybicocca.domain.model.account.AccountId
import java.time.Instant

/** How a folder of the student's came to be. */
enum class FolderKind {
    /** Made from "Nuova cartella": courses of another programme. */
    PROGRAMME,

    /** Opened from a link or a QR code someone shared. Only its name can change. */
    IMPORTED,
}

/**
 * A folder the student added beside their account's: its courses' lessons and exam dates are
 * read live, the folder only says which.
 *
 * @property programId The programme's `cdsId`, which the public exam page asks for; null until it
 *   is known.
 * @property departmentCode The programme's department (`dipCod`), which picks the page's `FAC_ID`.
 * @property programmeName The programme's name as Esse3 spells it, shown under the folder's.
 * @property label Optional personal relationship/tag for an imported account (e.g. "Amica"),
 *   shown as the subtitle in the bottom account switcher.
 */
data class CalendarFolder(
    val accountId: AccountId,
    val id: String,
    val kind: FolderKind,
    val definition: FolderDefinition,
    val programId: Long?,
    val departmentCode: String?,
    val programmeName: String?,
    val sortOrder: Int,
    val createdAt: Instant,
    val updatedAt: Instant,
    val label: String? = null,
) {
    val name: String get() = definition.name

    val scope: CalendarScope.Folder get() = CalendarScope.Folder(id)

    companion object {
        /** Longest custom label kept on an imported account. */
        const val LABEL_MAX = 40
    }
}

/** Whether all, some or none of a folder's sources are shown. */
enum class FolderVisibility { ALL, SOME, NONE }
