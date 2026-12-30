package it.attendance100.mybicocca.domain.model.account

/** A university service an account signs in to on its own. */
enum class AccountService { ESSE3, ELEARNING }

/**
 * The services an account can't reach any more until the student signs in again. Everything already
 * saved stays, and so do the other services and the other accounts.
 *
 * @property passwordSaved Whether there is an Esse3 password at all; false when it was never saved
 *   or got lost, rather than refused.
 */
data class EndedAccess(
    val services: Set<AccountService>,
    val passwordSaved: Boolean = true,
)
