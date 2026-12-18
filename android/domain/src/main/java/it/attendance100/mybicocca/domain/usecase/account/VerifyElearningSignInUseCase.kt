package it.attendance100.mybicocca.domain.usecase.account

import it.attendance100.mybicocca.domain.model.account.ElearningVerificationResult
import it.attendance100.mybicocca.domain.repository.AccountRepository
import javax.inject.Inject

/**
 * Validates a Moodle browser-login callback token and loads the student's [LearningIdentity]
 * without persisting or activating the account yet.
 */
class VerifyElearningSignInUseCase @Inject constructor(
    private val accountRepository: AccountRepository,
) {
    suspend operator fun invoke(
        wsToken: String,
        privateToken: String?,
    ): ElearningVerificationResult = accountRepository.verifyElearning(wsToken, privateToken)
}
