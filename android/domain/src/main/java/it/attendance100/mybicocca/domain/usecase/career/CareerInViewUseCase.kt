package it.attendance100.mybicocca.domain.usecase.career

import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.CareerInView
import it.attendance100.mybicocca.domain.repository.CareerInViewRepository
import it.attendance100.mybicocca.domain.usecase.account.ObserveActiveAccountUseCase
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import javax.inject.Inject

/**
 * The career in view of the active account, shared by every career-dependent Servizi page and the
 * Profile: switching it on one page switches it on all of them. Null while nobody is signed in or
 * the account has no careers.
 */
class CareerInViewUseCase @Inject constructor(
    private val observeActiveAccount: ObserveActiveAccountUseCase,
    private val repository: CareerInViewRepository,
) {
    operator fun invoke(): Flow<CareerInView?> =
        combine(observeActiveAccount(), repository.observeChoices()) { account, choices ->
            account?.let { CareerInView.of(it.id, it.academic.careers, choices[it.id]) }
        }.distinctUntilChanged()

    fun show(accountId: AccountId, careerId: CareerId) = repository.choose(accountId, careerId)
}
