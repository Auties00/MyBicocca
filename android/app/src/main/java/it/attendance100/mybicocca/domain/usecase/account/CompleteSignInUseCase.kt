package it.attendance100.mybicocca.domain.usecase.account

import it.attendance100.mybicocca.domain.model.account.SignInResult
import it.attendance100.mybicocca.domain.model.account.VerifiedElearningSession
import it.attendance100.mybicocca.domain.model.account.VerifiedEsse3Session
import it.attendance100.mybicocca.domain.repository.AccountRepository
import javax.inject.Inject

/**
 * Persists and activates an account once both ESSE3 and E-Learning verifications have succeeded.
 */
class CompleteSignInUseCase @Inject constructor(
    private val accountRepository: AccountRepository,
) {
    suspend operator fun invoke(
        esse3: VerifiedEsse3Session,
        elearning: VerifiedElearningSession,
    ): SignInResult = accountRepository.completeSignIn(esse3, elearning)
}
