package it.attendance100.mybicocca.domain.usecase.calendar

import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.CalendarFolder
import it.attendance100.mybicocca.domain.model.calendar.FolderDefinition
import it.attendance100.mybicocca.domain.model.calendar.FolderKind
import it.attendance100.mybicocca.domain.repository.CalendarFolderRepository
import it.attendance100.mybicocca.domain.repository.OfferedProgramme
import kotlinx.coroutines.flow.first
import java.time.Instant
import java.util.UUID
import javax.inject.Inject

/**
 * Adds, renames and removes the folders the student keeps beside their account's. A new folder
 * goes last; its lessons and exam dates are read at once.
 */
class ManageCalendarFoldersUseCase @Inject constructor(
    private val repository: CalendarFolderRepository,
) {
    /** Adds a folder of [definition]; [programme] is what the offer says of its programme, when known. */
    suspend fun create(
        accountId: AccountId,
        kind: FolderKind,
        definition: FolderDefinition,
        programme: OfferedProgramme?,
        label: String? = null,
    ): CalendarFolder {
        val now = Instant.now(AppClock.clock)
        val existing = repository.observeFolders(accountId).first()
        val folder = CalendarFolder(
            accountId = accountId,
            id = UUID.randomUUID().toString(),
            kind = kind,
            definition = definition.copy(name = definition.name.trim().take(FolderDefinition.NAME_MAX)),
            programId = programme?.id,
            departmentCode = programme?.departmentCode,
            programmeName = programme?.name,
            sortOrder = (existing.maxOfOrNull { it.sortOrder } ?: -1) + 1,
            createdAt = now,
            updatedAt = now,
            label = normalizeLabel(label),
        )
        repository.saveFolder(folder)
        return folder
    }

    /** Gives [folder] the name [name] and optional [label], trimmed; nothing else of it changes. */
    suspend fun rename(folder: CalendarFolder, name: String, label: String? = folder.label) {
        val trimmed = name.trim().take(FolderDefinition.NAME_MAX)
        val cleanLabel = normalizeLabel(label)
        if (trimmed.isEmpty() || (trimmed == folder.name && cleanLabel == folder.label)) return
        repository.saveFolder(
            folder.copy(
                definition = folder.definition.copy(name = trimmed),
                label = cleanLabel,
                updatedAt = Instant.now(AppClock.clock),
            ),
            resync = false,
        )
    }

    suspend fun delete(accountId: AccountId, folderId: String) = repository.deleteFolder(accountId, folderId)

    private fun normalizeLabel(label: String?): String? =
        label?.trim()?.take(CalendarFolder.LABEL_MAX)?.takeIf { it.isNotEmpty() }
}
