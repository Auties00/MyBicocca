package it.attendance100.mybicocca.domain.model.account

/** What came of signing in again to one service of an account that is already saved. */
sealed interface SignInAgainResult {
    data object Done : SignInAgainResult
    data class Failed(val reason: SignInFailure) : SignInAgainResult

    /** The browser signed in as [signedInAs], another student than [account]; nothing was changed. */
    data class OtherAccount(val account: String, val signedInAs: String) : SignInAgainResult
}
