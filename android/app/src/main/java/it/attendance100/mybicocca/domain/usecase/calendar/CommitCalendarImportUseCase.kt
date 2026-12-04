package it.attendance100.mybicocca.domain.usecase.calendar

import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.BundleImportMode
import it.attendance100.mybicocca.domain.model.calendar.BundlePreview
import it.attendance100.mybicocca.domain.model.calendar.CalendarFile
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.ImportPlan
import it.attendance100.mybicocca.domain.model.calendar.NewCalendar
import it.attendance100.mybicocca.domain.repository.UserCalendarRepository
import javax.inject.Inject

/** Imports a calendar file as its preview described it. Importing the same file again adds nothing. */
class CommitCalendarImportUseCase @Inject constructor(
    private val repository: UserCalendarRepository,
) {
    /** @see UserCalendarRepository.commitIcsImport */
    suspend fun ics(
        accountId: AccountId,
        plan: ImportPlan,
        newCalendar: NewCalendar?,
        includeDuplicates: Boolean,
    ): CalendarId = repository.commitIcsImport(accountId, plan, newCalendar, includeDuplicates)

    /** @see UserCalendarRepository.commitBundleImport */
    suspend fun bundle(
        accountId: AccountId,
        file: CalendarFile,
        mode: BundleImportMode,
        applySystemSettings: Boolean,
    ): BundlePreview = repository.commitBundleImport(accountId, file.name, file.bytes, mode, applySystemSettings)
}
