package it.attendance100.mybicocca.domain.usecase.elearning.quiz

import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.elearning.quiz.AttemptAnswer
import it.attendance100.mybicocca.domain.model.elearning.quiz.AttemptId
import it.attendance100.mybicocca.domain.repository.ElearningQuizRepository
import javax.inject.Inject

/** Keeps an attempt's unsent answers on the device while they wait to be sent. */
class KeepQuizDraftUseCase @Inject constructor(
    private val repository: ElearningQuizRepository,
) {
    suspend operator fun invoke(
        accountId: AccountId,
        attemptId: AttemptId,
        unsent: List<AttemptAnswer>,
        leftOut: List<Int> = emptyList(),
        isTold: Boolean = false,
    ) = repository.keepDraft(accountId, attemptId, unsent, leftOut, isTold)
}
