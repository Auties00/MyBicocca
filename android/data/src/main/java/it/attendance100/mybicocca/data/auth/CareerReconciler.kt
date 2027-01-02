package it.attendance100.mybicocca.data.auth

import it.attendance100.mybicocca.domain.model.account.AccountEvent
import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.career.Career
import it.attendance100.mybicocca.domain.model.career.isOpen
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Diffs the cached career list against a freshly fetched Esse3 snapshot and reports the open
 * careers that newly appeared as account events.
 */
@Singleton
class CareerReconciler @Inject constructor() {

    fun reconcile(
        accountId: AccountId,
        previous: List<Career>,
        current: List<Career>,
    ): List<AccountEvent> {
        val events = mutableListOf<AccountEvent>()
        val previousIds = previous.mapTo(mutableSetOf()) { it.id }

        for (career in current) {
            if (career.id !in previousIds && career.status.isOpen) {
                events += AccountEvent.NewCareerAvailable(accountId, career)
            }
        }

        return events
    }
}
