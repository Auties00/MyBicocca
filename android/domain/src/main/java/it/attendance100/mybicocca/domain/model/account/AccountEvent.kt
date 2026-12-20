package it.attendance100.mybicocca.domain.model.account

import it.attendance100.mybicocca.domain.model.career.Career

/**
 * One-shot session events emitted by the data layer (career reconciliation after a refresh,
 * authentication failures) and surfaced by the account UI as banners and dialogs.
 */
sealed interface AccountEvent {
    /** A career refresh revealed a selectable career that was not stored, e.g. a new enrollment. */
    data class NewCareerAvailable(val accountId: AccountId, val career: Career) : AccountEvent

    /** The stored credentials stopped working against Esse3; a manual sign-in is required. */
    data class RequireReauth(val accountId: AccountId, val cause: Throwable) : AccountEvent

    /**
     * The account's stored credentials are gone (never saved, or lost to a storage change), so
     * nothing can renew its sessions until the user signs in again.
     */
    data class CredentialsLost(val accountId: AccountId) : AccountEvent
}
