package it.attendance100.mybicocca.domain.usecase.account

import it.attendance100.mybicocca.domain.model.account.Account
import it.attendance100.mybicocca.domain.model.account.EndedAccess
import it.attendance100.mybicocca.domain.repository.AccountRepository
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import javax.inject.Inject

/** The active account with what it has to sign in to again, null while all is well. */
class ObserveEndedAccessUseCase @Inject constructor(
    private val accountRepository: AccountRepository,
) {
    operator fun invoke(): Flow<Pair<Account, EndedAccess>?> =
        combine(accountRepository.observeActiveAccount(), accountRepository.observeEndedAccess()) { active, ended ->
            active?.let { account -> ended[account.id]?.let { account to it } }
        }.distinctUntilChanged()
}
