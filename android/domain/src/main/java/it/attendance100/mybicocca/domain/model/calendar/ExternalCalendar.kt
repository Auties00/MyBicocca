package it.attendance100.mybicocca.domain.model.calendar

import it.attendance100.mybicocca.domain.model.account.AccountId
import java.time.Instant

/** How an external calendar added by the student came to be. */
enum class ExternalCalendarKind {
    /** Made from "Segui un corso di studi": courses of another programme. */
    PROGRAMME,

    /** Opened from a link or a QR code someone shared. Only its name and label can change. */
    IMPORTED,
}

/**
 * An external calendar the student added beside their account's: its courses' lessons and exam
 * dates are read live, the calendar definition only says which.
 *
 * @property programId The programme's `cdsId`, which the public exam page asks for; null until it
 *   is known.
 * @property departmentCode The programme's department (`dipCod`), which picks the page's `FAC_ID`.
 * @property programmeName The programme's name as Esse3 spells it, shown under the calendar's.
 * @property label Optional personal relationship/tag for an imported calendar (e.g. "Amica"),
 *   shown as the subtitle when editing details.
 */
data class ExternalCalendar(
    val accountId: AccountId,
    val id: String,
    val kind: ExternalCalendarKind,
    val definition: ExternalCalendarDefinition,
    val programId: Long?,
    val departmentCode: String?,
    val programmeName: String?,
    val sortOrder: Int,
    val createdAt: Instant,
    val updatedAt: Instant,
    val label: String? = null,
) {
    val name: String get() = definition.name

    val scope: CalendarScope.External get() = CalendarScope.External(id)

    companion object {
        /** Longest custom label kept on an imported calendar. */
        const val LABEL_MAX = 40
    }
}

/** Whether all, some or none of a calendar group's sources are shown. */
enum class CalendarGroupVisibility { ALL, SOME, NONE }
