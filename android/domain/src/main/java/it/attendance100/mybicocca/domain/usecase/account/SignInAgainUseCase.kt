package it.attendance100.mybicocca.domain.usecase.account

import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.account.SignInAgainResult
import it.attendance100.mybicocca.domain.repository.AccountRepository
import javax.inject.Inject

/** Signs a saved account in to one of its services again, leaving everything else of it as it is. */
class SignInAgainUseCase @Inject constructor(
    private val accountRepository: AccountRepository,
) {
    suspend fun toEsse3(accountId: AccountId, password: String): SignInAgainResult =
        accountRepository.signInAgainToEsse3(accountId, password)

    suspend fun toElearning(accountId: AccountId, wsToken: String, privateToken: String?): SignInAgainResult =
        accountRepository.signInAgainToElearning(accountId, wsToken, privateToken)
}
