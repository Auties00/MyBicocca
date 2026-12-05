package it.attendance100.mybicocca.data.repository

import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.repository.CareerInViewRepository
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import javax.inject.Inject
import javax.inject.Singleton

/** In memory on purpose: the choice is not kept across restarts. */
@Singleton
class CareerInViewRepositoryImpl @Inject constructor() : CareerInViewRepository {

    private val choices = MutableStateFlow<Map<AccountId, CareerId>>(emptyMap())

    override fun observeChoices(): Flow<Map<AccountId, CareerId>> = choices.asStateFlow()

    override fun choose(accountId: AccountId, careerId: CareerId) {
        choices.update { it + (accountId to careerId) }
    }
}
