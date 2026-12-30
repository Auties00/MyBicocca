package it.attendance100.mybicocca.domain.usecase.elearning.quiz

import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.elearning.quiz.AttemptId
import it.attendance100.mybicocca.domain.model.elearning.quiz.AttemptQuestion
import it.attendance100.mybicocca.domain.repository.ElearningQuizRepository
import javax.inject.Inject

/**
 * Loads every question of an in-progress attempt as the e-learning platform has it now, so that
 * answers kept on this device are compared with those before they are sent. Throws on failure.
 */
class LoadAttemptQuestionsUseCase @Inject constructor(
    private val repository: ElearningQuizRepository,
) {
    suspend operator fun invoke(accountId: AccountId, attemptId: AttemptId): List<AttemptQuestion> =
        repository.loadAttemptQuestions(accountId, attemptId)
}
