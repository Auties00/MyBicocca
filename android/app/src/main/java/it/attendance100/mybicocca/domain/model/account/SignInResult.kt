package it.attendance100.mybicocca.domain.model.account

/**
 * Outcome of a sign-in attempt, returned (never thrown) by the data layer and rendered by the
 * auth screen.
 */
sealed interface SignInResult {
    /** Both platform logins succeeded; the account is saved and active. */
    data class Success(val account: Account) : SignInResult

    /** Sign-in did not complete; [reason] carries the classified cause. */
    data class Failure(
        val reason: SignInFailure,
    ) : SignInResult
}
