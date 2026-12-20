package it.attendance100.mybicocca.domain.usecase.calendar

import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendar
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendarDefinition
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendarKind
import it.attendance100.mybicocca.domain.repository.ExternalCalendarRepository
import it.attendance100.mybicocca.domain.repository.OfferedProgramme
import kotlinx.coroutines.flow.first
import java.time.Instant
import java.util.UUID
import javax.inject.Inject

/**
 * Adds, renames and removes the external calendars the student keeps beside their account's. A new
 * external calendar goes last; its lessons and exam dates are read at once.
 */
class ManageExternalCalendarsUseCase @Inject constructor(
    private val repository: ExternalCalendarRepository,
) {
    /** Adds an external calendar of [definition]; [programme] is what the offer says of its programme, when known. */
    suspend fun create(
        accountId: AccountId,
        kind: ExternalCalendarKind,
        definition: ExternalCalendarDefinition,
        programme: OfferedProgramme?,
        label: String? = null,
    ): ExternalCalendar {
        val now = Instant.now(AppClock.clock)
        val existing = repository.observeCalendars(accountId).first()
        val calendar = ExternalCalendar(
            accountId = accountId,
            id = UUID.randomUUID().toString(),
            kind = kind,
            definition = definition.copy(name = definition.name.trim().take(ExternalCalendarDefinition.NAME_MAX)),
            programId = programme?.id,
            departmentCode = programme?.departmentCode,
            programmeName = programme?.name,
            sortOrder = (existing.maxOfOrNull { it.sortOrder } ?: -1) + 1,
            createdAt = now,
            updatedAt = now,
            label = normalizeLabel(label),
        )
        repository.saveCalendar(calendar)
        return calendar
    }

    /** Gives [calendar] the name [name] and optional [label], trimmed; nothing else of it changes. */
    suspend fun rename(calendar: ExternalCalendar, name: String, label: String? = calendar.label) {
        val trimmed = name.trim().take(ExternalCalendarDefinition.NAME_MAX)
        val cleanLabel = normalizeLabel(label)
        if (trimmed.isEmpty() || (trimmed == calendar.name && cleanLabel == calendar.label)) return
        repository.saveCalendar(
            calendar.copy(
                definition = calendar.definition.copy(name = trimmed),
                label = cleanLabel,
                updatedAt = Instant.now(AppClock.clock),
            ),
            resync = false,
        )
    }

    suspend fun delete(accountId: AccountId, calendarId: String) = repository.deleteCalendar(accountId, calendarId)

    private fun normalizeLabel(label: String?): String? =
        label?.trim()?.take(ExternalCalendar.LABEL_MAX)?.takeIf { it.isNotEmpty() }
}
