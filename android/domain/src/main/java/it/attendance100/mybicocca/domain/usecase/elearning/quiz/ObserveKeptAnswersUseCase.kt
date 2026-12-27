package it.attendance100.mybicocca.domain.usecase.elearning.quiz

import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.elearning.quiz.KeptAnswers
import it.attendance100.mybicocca.domain.repository.ElearningQuizRepository
import kotlinx.coroutines.flow.Flow
import javax.inject.Inject

/** Streams the answers of all attempts that this device keeps because the platform may not have them. */
class ObserveKeptAnswersUseCase @Inject constructor(
    private val repository: ElearningQuizRepository,
) {
    operator fun invoke(accountId: AccountId): Flow<List<KeptAnswers>> = repository.observeKeptAnswers(accountId)
}
