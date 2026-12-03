package it.attendance100.mybicocca.domain.usecase.account

import it.attendance100.mybicocca.domain.model.account.SignInResult
import it.attendance100.mybicocca.domain.model.account.VerifiedElearningSession
import it.attendance100.mybicocca.domain.model.account.VerifiedEsse3Session
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.repository.AccountRepository
import javax.inject.Inject

/**
 * Persists and activates an account once both Esse3 and E-Learning verifications have succeeded,
 * with the career picked while signing in when there is one.
 */
class CompleteSignInUseCase @Inject constructor(
    private val accountRepository: AccountRepository,
) {
    suspend operator fun invoke(
        esse3: VerifiedEsse3Session,
        elearning: VerifiedElearningSession,
        selectedCareerId: CareerId? = null,
    ): SignInResult = accountRepository.completeSignIn(esse3, elearning, selectedCareerId)
}
