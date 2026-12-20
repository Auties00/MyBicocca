package it.attendance100.mybicocca.domain.usecase.courseselection

import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.courseselection.CourseSelection
import it.attendance100.mybicocca.domain.repository.CourseSelectionRepository
import javax.inject.Inject

/** Saves the courses a student wants in the calendar, which then shows their lessons. */
class SaveCourseSelectionUseCase @Inject constructor(
    private val repository: CourseSelectionRepository,
) {
    suspend operator fun invoke(accountId: AccountId, careerId: CareerId, selection: CourseSelection) =
        repository.saveSelection(accountId, careerId, selection)
}
