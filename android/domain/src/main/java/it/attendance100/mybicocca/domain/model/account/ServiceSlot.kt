package it.attendance100.mybicocca.domain.model.account

/**
 * Whose Library, CoffeecApp or Fresh & Natural sign-in a call reads or writes. Each account keeps
 * its own; a sign-in made while an account is being set up waits in [Staged] until that account is
 * saved.
 */
sealed interface ServiceSlot {
    /** The account that is active when the call is made. */
    data object Active : ServiceSlot
    data object Staged : ServiceSlot

    /** One account's own, whichever is active: for an answer that may come after a switch. */
    data class Of(val accountId: AccountId) : ServiceSlot
}
