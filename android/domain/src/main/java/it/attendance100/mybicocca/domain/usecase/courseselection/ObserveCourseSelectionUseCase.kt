package it.attendance100.mybicocca.domain.usecase.courseselection

import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.courseselection.CourseSelection
import it.attendance100.mybicocca.domain.repository.CourseSelectionRepository
import kotlinx.coroutines.flow.Flow
import javax.inject.Inject

/** Streams the saved course selection of a career; null while the account never saved one. */
class ObserveCourseSelectionUseCase @Inject constructor(
    private val repository: CourseSelectionRepository,
) {
    operator fun invoke(accountId: AccountId, careerId: CareerId): Flow<CourseSelection?> =
        repository.observeSelection(accountId, careerId)
}
