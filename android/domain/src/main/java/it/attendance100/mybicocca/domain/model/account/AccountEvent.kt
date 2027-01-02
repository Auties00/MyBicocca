package it.attendance100.mybicocca.domain.model.account

import it.attendance100.mybicocca.domain.model.career.Career

/**
 * One-shot session events emitted by the data layer (career reconciliation after a refresh) and
 * surfaced by the account UI as banners. That an account has to sign in again is no event but a
 * state, [EndedAccess].
 */
sealed interface AccountEvent {
    /** A career refresh revealed a selectable career that was not stored, e.g. a new enrollment. */
    data class NewCareerAvailable(val accountId: AccountId, val career: Career) : AccountEvent
}
