package it.attendance100.mybicocca.domain.repository

import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.career.CareerId
import kotlinx.coroutines.flow.Flow

/**
 * The career each account was last switched to on a career-dependent page. Held for the app
 * session only: a fresh start shows every account's newest open career again.
 */
interface CareerInViewRepository {
    fun observeChoices(): Flow<Map<AccountId, CareerId>>

    fun choose(accountId: AccountId, careerId: CareerId)
}
