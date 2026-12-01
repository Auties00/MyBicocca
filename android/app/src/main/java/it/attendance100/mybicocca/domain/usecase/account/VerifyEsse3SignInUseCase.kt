package it.attendance100.mybicocca.domain.usecase.account

import it.attendance100.mybicocca.domain.model.account.Esse3VerificationResult
import it.attendance100.mybicocca.domain.model.account.SignInFailure
import it.attendance100.mybicocca.domain.repository.AccountRepository
import kotlinx.coroutines.flow.first
import javax.inject.Inject

/**
 * Verifies Esse3 credentials without persisting or activating an account yet.
 *
 * Rejects an account that is already stored on this device before any network call by comparing
 * the normalized local part against both stored identities (Esse3 and Moodle usernames).
 */
class VerifyEsse3SignInUseCase @Inject constructor(
    private val accountRepository: AccountRepository,
) {
    suspend operator fun invoke(username: String, password: String): Esse3VerificationResult {
        val typed = username.normalizedLocalPart()
        if (typed.isBlank() || password.isBlank()) {
            return Esse3VerificationResult.Failure(SignInFailure.BadCredentials)
        }
        val alreadySignedIn = accountRepository.observeAccounts().first().any { account ->
            account.username.normalizedLocalPart() == typed ||
                account.learning.lmsUsername.normalizedLocalPart() == typed
        }
        if (alreadySignedIn) {
            return Esse3VerificationResult.Failure(SignInFailure.AlreadySignedIn)
        }
        return accountRepository.verifyEsse3(username, password)
    }
}

private fun String.normalizedLocalPart(): String = trim().lowercase().substringBefore('@')
